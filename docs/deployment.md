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
