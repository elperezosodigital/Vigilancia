# Vigilancia

Cuarto de vigilancia propio y gratis: todas las cámaras (Wyze, Eufy y el DVR Hikvision) en un solo programa, agrupadas por locación, con grabación, detección de personas y una app propia para iPhone, iPad y Android.

```
 Locación A        Locación B         Locación C
 (Wyze, Eufy)      (DVR Hikvision)    (Wyze)
      │                 │                 │
      └──── Tailscale (red privada gratis, sin abrir puertos) ────┐
                                                                   ▼
                                                   Server Windows (Docker)
                                                   ├─ Frigate: graba, detecta, mosaico
                                                   └─ Wyze Bridge: Wyze sin RTSP
                                                                   ▲
                                         App Vigilancia (iPhone, iPad, Android)
                                         con Tailscale encendido en el teléfono
```

Qué hay en el repo:

| Archivo | Para qué |
| --- | --- |
| `docker-compose.yml` | Levanta Frigate 0.18 y Wyze Bridge |
| `.env.example` | Plantilla de claves (se copia a `.env`, que nunca se sube) |
| `config/config.yml` | Cámaras, grupos por locación, grabación y detección |
| `app/` | App propia (Expo / React Native) para iPhone, iPad y Android |

Todo es gratis salvo una cosa que no depende de nosotros: para TestFlight Apple exige la cuenta de Apple Developer (US$99 al año). Android no necesita nada pago si se instala el APK directo.

---

## 1. Preparar el server Windows (una sola vez)

1. Instalá **Docker Desktop** (con WSL 2) y dejalo configurado para que arranque con Windows (Settings > General > *Start Docker Desktop when you sign in*).
2. Instalá **Git** y **Tailscale**. Entrá a Tailscale con tu cuenta.
3. En la consola de Tailscale (login.tailscale.com > DNS) activá **MagicDNS** y **HTTPS Certificates**.
4. Anotá la IP de Tailscale del server (empieza con `100.`). La vas a usar en el paso 3.

## 2. Unir cada locación a la red privada

El server tiene que poder ver las cámaras de cada sitio. En cada locación que no sea la del server hace falta **un equipo encendido siempre** con Tailscale como *subnet router* (una PC vieja, una Raspberry Pi o un router GL.iNet con Tailscale).

En ese equipo:

```
tailscale up --advertise-routes=192.168.20.0/24
```

(cambiá `192.168.20.0/24` por la red de ese sitio). Después, en la consola de Tailscale > Machines > ese equipo > *Edit route settings*, aprobá la ruta.

Importante: cada locación debe usar una red distinta (por ejemplo 192.168.1.x, 192.168.10.x, 192.168.20.x). Si dos sitios usan la misma, hay que cambiar una en su router.

En el server Windows, en el ícono de Tailscale, dejá marcado *Use Tailscale subnets*.

Las Wyze que pasan por Wyze Bridge no necesitan esto: el bridge las alcanza por la nube de Wyze. Las que tienen RTSP propio, las Eufy y el DVR sí.

## 3. Instalar el programa

En PowerShell:

```powershell
cd C:\
git clone https://github.com/elperezosodigital/Vigilancia.git
cd Vigilancia
copy .env.example .env
notepad .env
```

Completá en `.env`:

- **Wyze**: correo, clave, y API ID + API Key de https://developer-api-console.wyze.com
- **Hikvision**: usuario y clave del DVR.
- **Eufy y Wyze con RTSP**: el usuario y clave de RTSP que pusiste en cada app.

Después abrí `config\config.yml` y:

1. Cambiá `100.64.0.10` por la IP de Tailscale del server.
2. Reemplazá las cámaras de ejemplo por las tuyas (ver sección 4).
3. Armá los grupos en `camera_groups`, uno por locación.

Si querés guardar las grabaciones en otro disco, cambiá en `docker-compose.yml` la línea `./media:/media/frigate` por, por ejemplo, `D:/Vigilancia/media:/media/frigate`.

Arrancá todo:

```powershell
docker compose up -d
docker compose logs frigate | Select-String -Context 0,4 "default user"
```

Ahí aparece la clave del usuario `admin`, creada la primera vez (solo se muestra esa vez). Entrá a https://localhost:8971, cambiala, y en **Settings > Users** creá usuarios con rol *viewer* para quien solo mire.

Dejá la interfaz con dirección y certificado válidos dentro de Tailscale:

```powershell
tailscale serve --bg https+insecure://localhost:8971
```

La dirección queda como `https://<nombre-del-server>.<tu-red>.ts.net`. Esa es la que se pone en la app.

Si Windows pregunta por el firewall de Docker, permitilo en redes privadas (el video en vivo usa el puerto 8555).

## 4. Cómo se carga cada marca

Cada cámara se agrega en tres lugares de `config/config.yml`: su fuente en `go2rtc.streams`, la cámara en `cameras` y su grupo en `camera_groups`. Los nombres van en minúscula, sin espacios ni tildes (`local_caja`, `finca_porton`).

**DVR Hikvision**: cada cámara es un canal. Canal 1 = `101` (alta) y `102` (baja), canal 2 = `201` y `202`, y así.
```
rtsp://{FRIGATE_HIK_USER}:{FRIGATE_HIK_PASS}@IP-DEL-DVR:554/Streaming/Channels/101
```
Si no conecta, en el DVR ponés la autenticación RTSP en *digest/basic* con algoritmo *MD5*.

**Wyze con RTSP** (Cam v3, Pan v3, v4 con firmware RTSP): en la app Wyze, cámara > Configuración > Avanzado > RTSP, activalo y poné usuario y clave.
```
rtsp://{FRIGATE_WYZE_RTSP_USER}:{FRIGATE_WYZE_RTSP_PASS}@IP-DE-LA-CAMARA/live
```

**Wyze sin RTSP**: abrí http://localhost:5080 (panel de Wyze Bridge), copiá el nombre de cada cámara y usá:
```
rtsp://wyze-bridge:8554/nombre-de-la-camara
```

**Eufy**: en la app Eufy, cámara > Ajustes > Almacenamiento > NAS (RTSP), activalo y poné usuario y clave. La dirección exacta la muestra la app; normalmente es:
```
rtsp://{FRIGATE_EUFY_USER}:{FRIGATE_EUFY_PASS}@IP-DE-LA-CAMARA/live0
```
Las Eufy de batería solo transmiten mientras graban un evento; las de corriente transmiten siempre.

Después de cada cambio:
```powershell
docker compose restart frigate
```

## 5. La app

La app está en `app/`. Muestra:

- **Mosaico** de todas las cámaras con pestañas por locación (los mismos grupos de `camera_groups`). En iPad y teléfono acostado entran más columnas.
- **En vivo**: tocás una cámara y abre el video en tiempo real.
- **Grabaciones**: alertas, detecciones y la línea de tiempo de Frigate.

Para usarla, el teléfono tiene que tener la app **Tailscale** encendida con la misma cuenta. Al abrir Vigilancia se pone la dirección `https://<server>.<tu-red>.ts.net`, el usuario y la clave de Frigate.

### Compilar para iPhone y iPad (TestFlight)

Necesitás la cuenta de Apple Developer. Desde la Mac:

```bash
cd Vigilancia/app
npm install
npx eas-cli@latest login            # cuenta gratis de expo.dev
npx eas-cli@latest build -p ios --profile production
npx eas-cli@latest submit -p ios    # la sube a App Store Connect / TestFlight
```

EAS pide entrar con tu Apple ID la primera vez y crea solo los certificados. El plan gratis de EAS alcanza para esto. Si preferís compilar en tu Mac con Xcode: `npx expo prebuild -p ios`, abrís `ios/Vigilancia.xcworkspace`, *Product > Archive* y *Distribute App > TestFlight*.

El identificador de la app es `com.elperezosodigital.vigilancia` (en `app/app.json`); cambialo si ya usás otro.

### Compilar para Android

```bash
cd Vigilancia/app
npx eas-cli@latest build -p android --profile android-apk
```

Te da un enlace al APK; lo abrís en el teléfono y lo instalás (hay que permitir *instalar apps desconocidas*). Para Google Play hace falta la cuenta de desarrollador de Google.

### Probar mientras se desarrolla

```bash
cd Vigilancia/app
npm install
npx expo run:ios       # o: npx expo run:android
```

## 6. Mantenimiento

- Actualizar Frigate: cambiar la versión de la imagen en `docker-compose.yml` y `docker compose pull && docker compose up -d`. Leer antes las notas de la versión nueva.
- Ver el estado: https://localhost:8971 > System.
- Las claves solo viven en `.env` del server. Nunca subirlo al repo.
