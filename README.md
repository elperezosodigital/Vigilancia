# Vigilancia

Cuarto de vigilancia propio y gratis: todas las cámaras (Wyze, Eufy y el DVR Hikvision) en un solo programa, agrupadas por locación, con grabación, detección de personas y una app propia para iPhone, iPad y Android.

```
 Locación con DVR     Locaciones con Wyze      Locación con Eufy
 (Hikvision)          (sin equipo extra)       (sin equipo extra)
      │                     │                        │
  Tailscale            internet (P2P)            nube de Eufy
      └─────────────────────┼────────────────────────┘
                            ▼
                 Server Windows (Docker)
                 ├─ Frigate: graba, detecta, mosaico
                 ├─ Wyze Bridge: trae las Wyze por internet
                 └─ Eufy Bridge: trae las Eufy por internet
                                                                   ▲
                                         App Vigilancia (iPhone, iPad, Android)
                                         con Tailscale encendido en el teléfono
```

Qué hay en el repo:

| Archivo | Para qué |
| --- | --- |
| `docker-compose.yml` | Levanta Frigate 0.18, Wyze Bridge y Eufy Bridge |
| `.env.example` | Plantilla de claves (se copia a `.env`, que nunca se sube) |
| `config/config.inicial.yml` | Configuración inicial de Frigate (las 21 Wyze solo en vivo; bedroom, living_room y kitchen además detectan). `instalar.ps1` la copia a `config/config.yml` la primera vez; ese archivo queda solo en el server |
| `app/` | App propia (Expo / React Native) para iPhone, iPad y Android |
| `instalar.ps1` | Instala o actualiza todo en el server Windows |
| `.github/workflows/prueba.yml` | Prueba automática en GitHub en cada cambio |
| `tools/eufy-login.mjs` | Para poner el código de verificación de Eufy la primera vez |

Todo es gratis salvo una cosa que no depende de nosotros: para TestFlight Apple exige la cuenta de Apple Developer (US$99 al año). Android no necesita nada pago si se instala el APK directo.

## Pendientes de Hernán

Lo que falta depende de cosas que solo vos tenés:

- [ ] **Server Windows:** correr `preparar-server.ps1` (instala todo y baja el repo) y después `instalar.ps1` (secciones 1 y 3).
- [ ] **Claves en `.env`:** cuenta Wyze con API ID y API Key, cuenta Eufy aparte con las 2 solares compartidas, usuario y clave del DVR Hikvision.
- [x] **Cámaras Wyze:** las 21 ya vienen cargadas. Los nombres y los grupos por locación se arman desde la app (botón **Editar**).
- [ ] **Hikvision:** agregar sus canales en `config\config.yml` cuando tengas los datos (sección 4).
- [ ] **Eufy:** esperar a que Eufy Bridge soporte las SoloCam E42 (sección 4). Por ahora se abren con el acceso directo de la app.
- [ ] **DVR Hikvision:** si no está en la misma red que el server, poner en ese sitio un equipo con Tailscale (sección 2).
- [ ] **TestFlight:** cuenta de Apple Developer y compilar con EAS o Xcode (sección 5). Si usás otro identificador de app, cambiarlo en `app/app.json`.
- [ ] **Teléfonos:** instalar Tailscale y la app Vigilancia, y entrar con un usuario de Frigate.
- [ ] **Avisos al teléfono:** `npx eas-cli@latest init` una vez en `app/` antes de compilar, y para Android el archivo de Firebase (sección 5, "Avisos al teléfono"). Probar en un iPhone de verdad.

---

## 1. Preparar el server Windows (una sola vez)

1. En el server, abrí **PowerShell como administrador** (clic derecho en Inicio > Terminal (Administrador)) y pegá:
   ```powershell
   cd $env:TEMP
   Invoke-WebRequest https://raw.githubusercontent.com/elperezosodigital/Vigilancia/main/preparar-server.ps1 -OutFile preparar-server.ps1
   powershell -ExecutionPolicy Bypass -File .\preparar-server.ps1
   ```
   Instala WSL 2, Docker Desktop, Git y Tailscale, y baja el repo a `C:\Vigilancia`. Si dice que hay que reiniciar, reiniciá y corré la última línea de nuevo.
2. Abrí **Docker Desktop** una vez, aceptá los términos y en Settings > General marcá *Start Docker Desktop when you sign in*.
3. Abrí **Tailscale** y entrá con tu cuenta.
3. En la consola de Tailscale (login.tailscale.com > DNS) activá **MagicDNS** y **HTTPS Certificates**.

## 2. Unir las locaciones que lo necesitan

Qué necesita cada tipo de cámara para llegar al server:

| Cámara | ¿Hace falta un equipo en su sitio? |
| --- | --- |
| Wyze por Wyze Bridge | No: en la red del server van directo y en otra casa el puente busca conexión por internet, según el modelo y el router |
| Eufy por Eufy Bridge | No, llegan por la nube de Eufy |
| DVR Hikvision | Sí, salvo que esté en la misma red que el server |
| Wyze con RTSP propio | Sí, salvo que esté en la misma red que el server |

Si una Wyze con RTSP está en un sitio sin equipo, se puede pasar por Wyze Bridge igual que las otras.

Para los sitios que sí lo necesitan, hace falta **un equipo encendido siempre** con Tailscale como *subnet router* (una PC vieja, una Raspberry Pi o un router GL.iNet con Tailscale).

En ese equipo:

```
tailscale up --advertise-routes=192.168.20.0/24
```

(cambiá `192.168.20.0/24` por la red de ese sitio). Después, en la consola de Tailscale > Machines > ese equipo > *Edit route settings*, aprobá la ruta.

Importante: cada locación debe usar una red distinta (por ejemplo 192.168.1.x, 192.168.10.x, 192.168.20.x). Si dos sitios usan la misma, hay que cambiar una en su router.

En el server Windows, en el ícono de Tailscale, dejá marcado *Use Tailscale subnets*.

## 3. Instalar el programa

En PowerShell (el repo ya quedó en `C:\Vigilancia` con el paso 1):

```powershell
cd C:\Vigilancia
copy .env.example .env
notepad .env
```

Completá en `.env`:

- **Wyze**: correo, clave, y API ID + API Key de https://developer-api-console.wyze.com
- **Hikvision**: usuario y clave del DVR.
- **Eufy**: correo y clave de una cuenta Eufy aparte (ver sección 4) y el país de la cuenta.
- **Wyze con RTSP**: el usuario y clave de RTSP que pusiste en la app.

Las 21 cámaras Wyze ya vienen en la configuración inicial. Los nombres y los grupos por locación se arman después desde la app, con el botón **Editar** (sección 5).

La IP de Tailscale del server no hace falta ponerla: `instalar.ps1` la busca sola y la guarda en `.env`.

Si querés guardar las grabaciones en otro disco, cambiá en `docker-compose.yml` la línea `./media:/media/frigate` por, por ejemplo, `D:/Vigilancia/media:/media/frigate`.

Arrancá todo con el script, que revisa la configuración, descarga, levanta y te muestra la clave del usuario `admin` la primera vez (solo se muestra esa vez):

```powershell
powershell -ExecutionPolicy Bypass -File .\instalar.ps1
```

El mismo script sirve para actualizar después de cambiar la configuración. Entrá a https://localhost:8971, cambiala, y en **Settings > Users** creá usuarios con rol *viewer* para quien solo mire.

El script también publica Vigilancia dentro de Tailscale, con certificado válido, en `https://<nombre-del-server>.<tu-red>.ts.net:8443`. Usa el puerto 8443 para no pisar otro programa que ya tenga la dirección sola. En la app alcanza con poner la dirección sin el puerto: lo busca ella. En un navegador sí hay que ponerlo.

Si Windows pregunta por el firewall de Docker, permitilo en redes privadas (el video en vivo usa el puerto 8555).

## 4. Cómo se carga cada marca

Cada cámara se agrega en dos lugares de `config\config.yml` del server: su fuente en `go2rtc.streams` y la cámara en `cameras`. Después de `docker compose restart frigate`, se pone en su grupo desde la app. Los nombres van en minúscula, sin espacios ni tildes (`local_caja`, `finca_porton`).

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

**Eufy por internet (Eufy Bridge)**: es opcional y no necesita nada en el sitio de las cámaras. Si `EUFY_EMAIL` queda vacío en `.env`, el puente no arranca y las Eufy se siguen viendo solo en su app.

1. Creá una cuenta Eufy nueva (otro correo) y, desde tu cuenta principal en la app Eufy, compartile las cámaras. Eufy permite una sola sesión por cuenta; si el bridge usa la misma que tu teléfono, se sacan uno al otro.
2. Poné ese correo y clave en `.env` (`EUFY_EMAIL`, `EUFY_PASSWORD`, `EUFY_COUNTRY`).
3. La primera vez Eufy manda un código de verificación al correo. Ponelo así:
   ```powershell
   docker cp tools\eufy-login.mjs eufy-bridge:/app/eufy-login.mjs
   docker exec -it -w /app/data eufy-bridge node /app/eufy-login.mjs ws://127.0.0.1:3000/ws
   ```
   Si en vez de código pide un captcha, la imagen queda en `eufy-bridge\captcha.png`. Abrila y escribí lo que dice. Cuando muestra `authenticated`, ya está. La sesión queda guardada y no hay que repetirlo.
4. Abrí http://localhost:1984 en el server: aparece cada Eufy por su número de serie (empieza con `T8`). En `config.yml` va así:
   ```
   rtsp://eufy-bridge:8554/NUMERO-DE-SERIE
   ```

**Estado (dic 2026):** las 2 Eufy de Hernán son SoloCam E42 con HomeBase 3 y Eufy Bridge todavía no las encuentra (y a otros usuarios el video en vivo de la E42 les falla: [reporte](https://github.com/mega-yfue/ha-eufy-sdk-bridge/issues/177)). Mientras tanto aparecen en la app como un acceso directo a la app Eufy (`app/src/lib/external.ts`) y el puente queda apagado: en `.env` la línea `EUFY_EMAIL` va comentada con `#` adelante. Cuando el puente las soporte, se quita el `#`, se cargan acá y se borran del acceso directo.

Cuando funcionen, como son **solares** (batería con panel) en `config.yml` van con `enabled: false`: Frigate no las mantiene prendidas ni graba con ellas, porque transmitir todo el día les acaba la batería. En la app aparecen en su grupo con el aviso *Cámara solar*; al tocarlas se ven en vivo, aunque tardan entre 5 y 20 segundos en despertar. Las alertas y grabaciones de movimiento siguen en la app Eufy, como hasta ahora.

Si alguna vez ponés una Eufy con corriente, se carga igual pero sin `enabled: false`, y graba todo el tiempo como las demás.

**Eufy en la misma red que el server**: si alguna tiene RTSP (app Eufy > cámara > Ajustes > Almacenamiento > NAS (RTSP)), se puede conectar directo:
```
rtsp://{FRIGATE_EUFY_USER}:{FRIGATE_EUFY_PASS}@IP-DE-LA-CAMARA/live0
```

Después de cada cambio:
```powershell
docker compose restart frigate
```

## 5. La app

La app está en `app/`. Muestra:

- **Mosaico** de todas las cámaras con pestañas por locación (los mismos grupos que ve Frigate). En iPad y teléfono acostado entran más columnas. Todas se ven **en vivo** y se conectan solo mientras están a la vista; con el botón *En vivo / Fotos* se cambia a fotos cada 3 segundos, que muestran solo las cámaras con detección.
- **En vivo**: tocás una cámara y abre el video en tiempo real.
- **Grabaciones**: alertas, detecciones y la línea de tiempo de Frigate.
- **Revisar**: las alertas con foto, filtros, *Marcar todo como visto*, el resumen de hoy y **Buscar** por descripción ("camioneta blanca"; hay que encenderla una vez, usa más procesador).
- **Botón Avisos** (🔔, solo admin), arriba del mosaico: enciende o apaga la detección de personas en bedroom, living_room y kitchen y los avisos de ese teléfono. Viene apagado; apagado no gasta procesador.
- **Botón Grabar** (solo admin), dentro de cada cámara: ninguna cámara graba sola. El video queda en `grabaciones\` del server, se corta solo a los 30 minutos y se ve, comparte o borra en Grabaciones > *Videos del botón Grabar*.
- **Grabaciones**: línea de tiempo por hora con marcas, compartir un minuto y **Ver otras cámaras en este mismo momento** (hasta 4, sincronizadas).
- **Estado** de cámaras, disco y procesador: el uso total del server, el de Docker, el de cada programa y las últimas 24 horas (lo mide `medir-cpu.ps1` cada minuto; en el server se ve con `.\medir-cpu.ps1 -Mostrar`).
- **Más**: avisos, mosaicos guardados (★), rotación de pestañas, **pantalla fija** para una tablet en la pared (se sale manteniendo apretado el texto de arriba), Face ID, usuarios por locación.
- **Vivo**: zoom con dos dedos, calidad alta o baja y ventana flotante en iPhone.
- **Widget** de iPhone y iPad "Última alerta" (se agrega desde la pantalla de inicio). Se actualiza cuando abrís la app.
- **Editar** (Más > Nombres y grupos): cambiar el nombre de cada cámara, crear grupos (locaciones), elegir qué cámaras van en cada uno, ordenarlos y borrarlos. Se guarda en el server al tocar *Guardar*, así se ve igual en todos los teléfonos y en Frigate, sin reiniciar nada. Solo lo puede hacer el usuario `admin` de Frigate.

Para usarla, el teléfono tiene que tener la app **Tailscale** encendida con la misma cuenta. Al abrir Vigilancia se pone la dirección `https://<server>.<tu-red>.ts.net`, el usuario y la clave de Frigate.

### Actualizaciones

- **Server:** `instalar.ps1` crea la tarea de Windows *Vigilancia - actualizar*, que cada 5 minutos corre `actualizar.ps1`. Si en GitHub no hay nada nuevo no toca nada. Si cambió solo la app o un texto, baja los archivos sin reiniciar nada; si cambió el programa de avisos, reinicia solo ese; si cambió `docker-compose.yml` o `instalar.ps1`, corre `instalar.ps1`, que recrea solo lo que cambió (Frigate sigue grabando si no le tocó). Registro en `logs\actualizar.log`. No hay que hacer `git pull` a mano; si tocás archivos del repo a mano en el server, la actualización se frena y lo anota en el registro.
- **App:** *Más > Buscar actualización* baja las mejoras sin pasar por TestFlight ni el APK; además las busca sola al abrir la app. Cada cambio de la app en GitHub se publica solo. Para eso, una vez: `eas init` (abajo) y en [expo.dev](https://expo.dev) > *Account settings > Access tokens* crear un token y guardarlo en GitHub en el repo > *Settings > Secrets and variables > Actions > New repository secret* con el nombre `EXPO_TOKEN`. Las mejoras que necesitan piezas nativas nuevas (por ejemplo un permiso nuevo) llegan solo con una versión nueva de TestFlight o del APK.

### Avisos al teléfono

El programa `avisos` (en `docker-compose.yml`) mira las alertas de Frigate cada 5 segundos y las manda por el servicio gratis de Expo a Apple y a Google. `instalar.ps1` lo levanta y lo publica en `https://<server>.<tu-red>.ts.net/avisos`. En la app: *Más > Avisos al teléfono > Activar*. Cada teléfono elige cámaras, tipo (personas, autos…), silenciar 1, 4 u 8 horas, horas de silencio, juntar repetidos, modo **Casa** (no avisa) o **Fuera**, el cambio solo al llegar a casa (usa la ubicación "Siempre") y el resumen del día (20 h, se cambia con `AVISOS_RESUMEN_HORA` en `.env`). Tocar el aviso abre el clip.

Lo que hay que hacer una vez:

1. En `app/`: `npx eas-cli@latest init` (crea el proyecto gratis en expo.dev y anota su número en `app.json`). Sin esto la app dice "se compiló sin eas init".
2. **iPhone:** al compilar con EAS, contestá que sí cuando pregunta por las notificaciones push; crea solo la clave de Apple.
3. **Android:** crear un proyecto gratis en [Firebase](https://console.firebase.google.com), agregar una app Android con `com.elperezosodigital.vigilancia`, bajar `google-services.json` y ponerlo en `app/` (no se sube al repo). Después subir la clave de cuenta de servicio a expo.dev como dice [la guía de Expo](https://docs.expo.dev/push-notifications/fcm-credentials).

En Android el aviso trae la foto. En iPhone por ahora llega solo con texto: la foto necesita una pieza nativa extra (Notification Service Extension) que dejamos para después de probar los avisos en tu iPhone.

**Plan B mientras tanto:** *Avisos* tiene, para el admin, "Avisos de la página de Frigate": se pone un correo, Frigate se reinicia y después se instala la página de Frigate en el teléfono (Compartir > Agregar a inicio) y se activan sus notificaciones.

### Compilar desde GitHub (sin la Mac)

En el repo: *Actions > Compilar la app > Run workflow*. Compila en Expo con el secreto `EXPO_TOKEN`; el enlace al APK queda en el resumen. Para subir a TestFlight usa la clave de App Store Connect que EAS ya guardó (*[Expo] EAS Submit*); solo necesita `ascAppId` en `app/eas.json` (el *Apple ID* numérico de la app en App Store Connect > Información de la app). Con *solo-testflight* sube la última compilación sin compilar de nuevo.

### Compilar para iPhone y iPad (TestFlight)

> El repo usa el formato SHA-256 de git y EAS solo acepta el formato viejo, así que **todos** los comandos `eas build`, `eas submit` y `eas update` van con estas dos variables, desde la carpeta `app` (si no, falla con *"gitCommitHash" length must be 40 characters long*):
>
> ```bash
> export EAS_NO_VCS=1 EAS_PROJECT_ROOT="$PWD"
> ```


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

## 6. Prueba automática

Cada cambio que se sube a GitHub corre la prueba (pestaña *Actions* del repo):

- **Server**: valida `docker-compose.yml` y la configuración inicial con el mismo Frigate 0.18, y levanta Frigate, Wyze Bridge y Eufy Bridge de verdad para ver que arrancan, que la interfaz pide clave y que guardar nombres y grupos como lo hace la app funciona.
- **Server Windows**: corre `instalar.ps1` en Windows (PowerShell 5.1 y 7) y lo revisa con PSScriptAnalyzer. Los runners Windows de GitHub no pueden correr los contenedores Linux, así que el arranque real se prueba en Linux, que es lo mismo que Docker Desktop corre por dentro.
- **Avisos**: el programa de avisos arranca, lee las alertas de Frigate, rechaza pedidos sin sesión, registra un teléfono, guarda sus ajustes, arma un aviso de prueba (sin mandarlo) y cuenta el resumen del día. También que la búsqueda por descripción responde "apagada" de fábrica.
- **App**: tipos, paquete para iOS y Android, el APK de Android y la app de iPhone y iPad compilada para el simulador. El APK queda para bajar 14 días en la prueba (Actions > la prueba > *vigilancia-android-apk*), sirve para probar pero no está firmado con una clave tuya.

Lo que la prueba no cubre son las cámaras reales y las cuentas de Wyze y Eufy: eso solo se ve en el server.

## 7. Mantenimiento

- Actualizar Frigate: cambiar la versión de la imagen en `docker-compose.yml` y `docker compose pull && docker compose up -d`. Leer antes las notas de la versión nueva.
- Ver el estado: https://localhost:8971 > System.
- `config\config.yml` es del server y no está en el repo, así `git pull` no pisa los nombres y grupos que armaste en la app. Para empezar de cero: borralo y corré `.\instalar.ps1`, que lo vuelve a crear desde `config.inicial.yml`.
- Las claves solo viven en `.env` del server. Nunca subirlo al repo.
- Si abrís la app Eufy con la cuenta del bridge, el bridge pierde la sesión. Usá siempre tu cuenta principal en el teléfono.
