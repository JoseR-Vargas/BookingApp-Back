# Despliegue con dominio propio (Hostinger + Vercel)

Checklist para poner el dominio en producción. Todo está en dos proyectos de Vercel: el **front**
(el sitio) y el **back** (la API). El front proxya `/api` y `/socket.io` al back, así que el
navegador ve un solo sitio y la cookie de sesión del admin viaja sin problemas.

## 1. En Vercel: agregar el dominio al proyecto del FRONT

1. Abrí el proyecto del front en Vercel → **Settings → Domains**.
2. **Add Existing** → escribí el dominio, por ejemplo `bookingapp.lat`.
3. Vercel te muestra los registros DNS que tenés que poner en Hostinger. **Copiá los valores
   exactos que te muestre**: cada proyecto puede tener direcciones distintas.
4. Vercel va a pedirte un registro **TXT** en `_vercel` (verificación de propiedad). Copiá el valor
   que te muestre y ponelo en Hostinger también.

Si compraste el dominio con un hosting de Hostinger, revisá que no queden registros `A` o `AAAA`
apuntando a los servidores de Hostinger: si quedan, el dominio no llega a Vercel.

## 2. En Hostinger: los registros DNS

En hPanel → **Dominios → zona DNS → Administrar** (o "DNS zone"):

| Nombre | Tipo | Valor |
| --- | --- | --- |
| `@` | A | la dirección IPv4 que Vercel te muestra en Settings → Domains |
| `@` | AAAA | la dirección IPv6 que Vercel te muestra (si la muestra) |
| `www` | CNAME | `cname.vercel-dns.com` (o el destino que te muestre Vercel) |
| `_vercel` | TXT | el valor de verificación que te dio Vercel |

**No** pongas un `CNAME` en el dominio raíz: necesita registros `A`/`AAAA`. Si Vercel te muestra un
`CNAME` propio del proyecto (algo como `xxxx.vercel-dns-xxx.com`), usalo para `www`.

Los cambios de DNS tardan desde unos minutos hasta 24 horas. Para verificar:

```bash
dig A bookingapp.lat +short
dig CNAME www.bookingapp.lat +short
dig TXT _vercel.bookingapp.lat +short
```

## 3. En Vercel: el `www`

Vercel recomienda redirigir `www` al dominio raíz (o al revés, pero **uno solo**). En
**Settings → Domains** marcá el dominio que querés como principal y agregá la redirección. También
podes pedirle a Vercel que la agregue automáticamente.

## 4. Las variables de entorno del BACKEND

En Vercel, proyecto del back → **Settings → Environment Variables**:

| Variable | Valor |
| --- | --- |
| `ALLOWED_ORIGINS` | `https://bookingapp.lat,https://www.bookingapp.lat` |
| `PUBLIC_APP_URL` | `https://bookingapp.lat` |

- `ALLOWED_ORIGINS`: los sitios que pueden llamar la API directamente. El front casi siempre va por
  el proxy (mismo origen), así que esto es la red de seguridad.
- `PUBLIC_APP_URL`: la dirección pública del front. Es la que va en el enlace de cancelar de los
  correos. **Si queda la de Vercel, los correos mandan a los clientes a la URL vieja.**

## 4b. El disparo de los recordatorios (GitHub Actions)

Vercel Hobby solo permite crons diarios, así que los recordatorios los dispara el workflow
`.github/workflows/reminders.yml` del repo del back, cada 15 minutos (spec 46). En el repo
`BookingApp-Back` → **Settings → Secrets and variables → Actions**:

| Tipo | Nombre | Valor |
| --- | --- | --- |
| Secret | `CRON_SECRET` | El mismo valor que `CRON_SECRET` en Vercel |
| Variable | `API_BASE_URL` | `https://www.bookingapp.lat` |

```bash
gh secret set CRON_SECRET            # lo pide por stdin, no queda en el historial
gh variable set API_BASE_URL --body https://www.bookingapp.lat
gh workflow run reminders.yml        # prueba: tiene que terminar en verde
```

- Un 401 o un 5xx hace fallar el job y GitHub avisa por email.
- GitHub **desactiva los workflows programados** de un repo público tras 60 días sin actividad.
  Avisa por email antes; se reactiva desde la pestaña **Actions**.
- Si se rota `CRON_SECRET`, hay que cambiarlo en Vercel y en GitHub a la vez.

## 5. Redesplegar

1. Redesplegá el **back** (Deployments → el último → Redeploy) para que tome las variables nuevas.
2. Redesplegá el **front** para que tome el dominio.

Ojo: **Vercel no reconstruye solo con cada push** a la rama del proyecto. Hay que pedir el redeploy
a mano (o cambiar la configuración para que apunte a `master` y hacer merge).

## 6. Comprobar

```bash
# El sitio responde con el certificado del dominio
curl -sI https://bookingapp.lat | head -1

# La API pasa por el proxy del front (mismo origen)
curl -s https://bookingapp.lat/api/catalog | head -c 120

# La cookie de sesión: entrar y que el panel no tire 401
# (en el navegador: /n/<tu-negocio>/login → Configuración → Usuarios)
```

Si `https://bookingapp.lat/api/catalog` devuelve la lista de profesionales, el proxy está bien.
Si devuelve un error de CORS, falta `ALLOWED_ORIGINS` (o falta el redeploy del back).

## 7. Lo que NO hay que tocar

- El `vercel.json` del front ya proxya `/api` y `/socket.io` al back: no hay que cambiarlo para un
  dominio nuevo.
- El backend **no** necesita el dominio: sigue sirviendo en su URL `.vercel.app`, que es interna.
- La base de datos (Atlas) no cambia.

## Nota: el aviso en vivo del panel

El backend en Vercel es *serverless*: no puede mantener el socket abierto, así que el panel avisa de
las reservas nuevas **sondeando** cada 5 segundos (`GET /api/bookings/ids`). Con el dominio propio
no cambia: es una limitación del hosting, no del dominio. Si querés avisos instantáneos, el backend
tiene que mudarse a un host con proceso vivo (Render, Fly, Railway).

## Nota: el email de la reserva

La respuesta al cliente no espera al email. El envío se registra con `waitUntil` de Vercel, que
mantiene viva la función hasta que termina (dentro del `maxDuration`). Si ese contexto no está, el
back espera el envío antes de responder. Un email que falla queda en los logs y no afecta la reserva.

## Backup diario cifrado (GitHub Actions)

El workflow `.github/workflows/db-backup.yml` hace todos los días a las 04:00 de Montevideo un dump
de la base de producción, lo cifra con `age` y lo guarda 30 días como artifact. El repo es
**público**: cualquiera logueado en GitHub puede bajar los artifacts, por eso el backup va siempre
cifrado. Cómo generar la clave, descifrar y restaurar: `docs/atlas-limits.md`, sección
"Backup and restore".

Necesita dos cosas en el repo del back (**Settings → Secrets and variables → Actions**):

| Nombre | Tipo | Valor |
| --- | --- | --- |
| `MONGO_URI` | secret | la URI de la base de producción, con el nombre de la base en la ruta |
| `BACKUP_AGE_RECIPIENT` | variable | la clave pública de `age-keygen` (`age1...`) |

```bash
cd BookingApp_Back
gh secret set MONGO_URI                                   # te pide el valor sin mostrarlo
gh variable set BACKUP_AGE_RECIPIENT --body "age1..."     # solo la clave pública
gh workflow run db-backup.yml                             # prueba manual
gh run list --workflow db-backup.yml --limit 1            # tiene que terminar en verde
```

- La clave **privada** nunca va a GitHub: guardala en un gestor de contraseñas, fuera del repo y de
  la máquina de desarrollo. Sin ella, los backups no se pueden leer.
- Si Atlas no deja entrar a los runners de GitHub (access list sin `0.0.0.0/0`), el paso del dump
  falla: hay que ajustar el access list.
- Si falta el secret o la variable, el job falla con un mensaje que dice cuál falta. Si el dump sale
  vacío (menos de 1 KB cifrado), también falla.
- GitHub desactiva los workflows programados después de **60 días sin actividad** en el repo (avisa
  por email antes). Para reactivarlo: Actions → DB backup → **Enable workflow**, o
  `gh workflow enable db-backup.yml`.

## El dueño de la plataforma (`/owner`)

El panel de todos los negocios vive aparte, en `https://www.bookingapp.lat/owner`. No hay ningún
enlace hacia él en el sitio: se entra escribiendo la dirección. Se abre con un correo y una contraseña
propios, que **no** son los de ningún negocio.

La cuenta no se puede crear desde la web (un registro abierto sería una puerta a toda la
plataforma). Se crea desde tu computadora, apuntando a la base de producción:

```bash
cd BookingApp_Back
npm run owner:create -- --email tu-correo@ejemplo.com
# te pide la contraseña (10 a 128 caracteres) sin mostrarla en pantalla
```

- El comando usa el `MONGO_URI` de tu `.env`: si apunta a Atlas de producción, crea la cuenta allí.
- Si el correo ya existe, el comando falla. Para reponer una contraseña olvidada, borrá la cuenta en
  la colección `owner_users` y volvé a correr el comando.
- La sesión dura 7 días y vive en una cookie `owner_session` (`HttpOnly`, distinta de la de los
  negocios). Después de 5 intentos de ingreso desde una misma IP en 15 minutos, el login responde 429.
- La clave `PLATFORM_API_KEY` sigue sirviendo, pero solo para scripts (`x-platform-key`): el navegador
  ya no la guarda.

## La raíz del dominio

`https://www.bookingapp.lat/` muestra el sitio del producto (planes y alta). El negocio por defecto
responde en `/n/principal`. Sus rutas anteriores (`/disponibilidad`, `/login`, `/admin`,
`/cancelar/<token>`) siguen funcionando, para que los enlaces ya enviados por correo no se rompan.
