# App instalable (spec 37)

El panel de cada negocio se puede instalar como una app en Android y en iPhone. El backend arma el
**manifest** de ese negocio; el front lo enlaza, registra el service worker y muestra la guía.

## `GET /api/manifest?tenant=<slug>`

Público, sin sesión. Responde `application/manifest+json` con:

| Campo | Valor |
| --- | --- |
| `name` | el nombre de la marca del negocio; sin marca, el slug con mayúsculas (`barberia-sur` → `Barberia Sur`) |
| `short_name` | el nombre cortado a 12 caracteres |
| `start_url`, `scope` | `/n/<slug>/admin`: cada negocio es una app distinta |
| `display` | `standalone` |
| `theme_color`, `background_color` | el acento y el fondo de la marca |
| `icons` | el logo del negocio (`/api/branding/logo?tenant=<slug>&v=<fecha>`, `any` y `maskable`); sin logo, los íconos de BookingApp (`/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`) |

- Un negocio que no existe, vencido, sin verificar o esperando su plan responde `404 Negocio no encontrado`,
  igual que el resto de lo público (el candado de acceso corre antes).
- Nunca se mezcla el logo de un negocio con el de otro: el manifest y el logo se leen dentro del negocio
  que nombra `?tenant=`.
- La respuesta se guarda 5 minutos (`Cache-Control: public, max-age=300`).

El pedido de un ícono no lleva la cabecera `X-Tenant`, por eso la dirección del ícono lleva `?tenant=`
(las lecturas `GET` aceptan el negocio por la dirección).
