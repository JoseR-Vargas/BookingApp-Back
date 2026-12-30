# App instalable (specs 37 y 50)

Cada negocio se puede instalar como **dos apps** en Android y en iPhone:

- **La app de los clientes** (spec 50): abre la portada pública del negocio para reservar citas.
- **La app del panel** (spec 37): abre el panel del negocio, para el dueño y el personal.

El backend arma el **manifest** de cada app; el front lo enlaza, registra el service worker y muestra la guía.
Un negocio nuevo tiene sus dos apps sin configurar nada: todo sale de su marca.

## `GET /api/manifest?tenant=<slug>&app=<client|panel>`

Público, sin sesión. `app` es opcional: sin él responde la app del panel, como antes de la spec 50.
Responde `application/manifest+json` con:

| Campo                             | `app=client`                            | `app=panel` (o sin `app`)                     |
| --------------------------------- | --------------------------------------- | --------------------------------------------- |
| `id`, `start_url`, `scope`        | `/n/<slug>`                             | `/n/<slug>/admin`                             |
| `name`                            | el nombre del negocio                   | el nombre del negocio + ` Panel`              |
| `short_name`                      | el nombre, cortado a 12 caracteres      | `Panel ` + el nombre, cortado a 12 caracteres |
| `display`                         | `standalone`                            | `standalone`                                  |
| `theme_color`, `background_color` | el acento y el fondo de la marca        | igual                                         |
| `icons`                           | el logo del negocio o los de BookingApp | igual                                         |

- El nombre del negocio es el de su marca; sin marca, el slug con mayúsculas (`barberia-sur` → `Barberia Sur`).
- Íconos: el logo del negocio (`/api/branding/logo?tenant=<slug>&v=<fecha>`, `any` y `maskable`); sin logo, los
  de BookingApp (`/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`).
- El `id` del panel es su `start_url` de siempre: una app del panel instalada antes de la spec 50 sigue siendo
  la misma app, solo cambia el nombre bajo el ícono. Los `scope` se superponen (`/n/<slug>` contiene
  `/n/<slug>/admin`); los `id` distintos hacen que el celular las trate como dos apps.
- Un `app` que no es `client` ni `panel` responde `400 Datos inválidos.`
- Un negocio que no existe, vencido, sin verificar o esperando su plan responde `404 Negocio no encontrado`,
  igual que el resto de lo público (el candado de acceso corre antes), para las dos apps.
- Nunca se mezcla el logo de un negocio con el de otro: el manifest y el logo se leen dentro del negocio
  que nombra `?tenant=`.
- La respuesta se guarda 5 minutos (`Cache-Control: public, max-age=300`).

El pedido de un ícono no lleva la cabecera `X-Tenant`, por eso la dirección del ícono lleva `?tenant=`
(las lecturas `GET` aceptan el negocio por la dirección).
