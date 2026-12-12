# Qik Banco Digital — Accounts & Ledger Service

Servicio para abrir cuentas, registrar **créditos y débitos de forma atómica**, consultar el historial con filtros y paginación, y obtener un resumen de balance. Incluye una API en **NestJS + GraphQL** y una app móvil en **React Native (Expo)** que la consume.

| Capa | Tecnología |
|---|---|
| API | NestJS 11, TypeScript, GraphQL (code-first, Apollo Server 5), REST + Swagger solo para `auth` y `health` |
| Datos | PostgreSQL 16 (TypeORM, migraciones), Redis 7 (caché de lectura y límites de frecuencia) |
| Seguridad | JWT (HS256), bcrypt, guard global, límites de frecuencia por IP y por usuario |
| Móvil | Expo SDK 58 + React Native, Apollo Client 4, React Navigation, `expo-secure-store` |
| Pruebas | Jest 30 + Supertest (backend), jest-expo + Testing Library (móvil) |

## Contenido

1. [Inicio rápido](#inicio-rápido)
2. [Requisitos](#requisitos)
3. [Backend](#backend)
4. [App móvil](#app-móvil)
5. [Pruebas](#pruebas)
6. [Arquitectura](#arquitectura)
7. [Decisiones de diseño](#decisiones-de-diseño)
8. [Seguridad](#seguridad)
9. [Solución de problemas](#solución-de-problemas)
10. [Alcance y limitaciones](#alcance-y-limitaciones)

## Inicio rápido

Desde cero, en tres terminales. Los comandos funcionan igual en Windows (PowerShell), macOS y Linux, salvo la copia del `.env`.

```bash
# 1. Infraestructura (PostgreSQL + Redis)
docker compose up -d
docker compose ps                  # ambos servicios deben aparecer como "healthy"

# 2. Backend (puerto 3000)
cd backend
cp .env.example .env               # Windows: copy .env.example .env
npm ci
npm run migration:run              # crea las tablas (synchronize está desactivado)
npm run start:dev

# 3. App móvil
cd mobile
npm ci
npm start                          # escanea el QR con Expo Go
```

Comprobación rápida: `http://localhost:3000/health` debe responder `{"status":"ok",...}` con `database` y `redis` en `up`. En desarrollo, la documentación interactiva está en `http://localhost:3000/docs` (Swagger, para `auth` y `health`) y `http://localhost:3000/graphql` (Apollo Sandbox, para el dominio).

## Requisitos

- **Node.js** `^22.13` o `>=24.11` y **npm** (el proyecto usa npm, no pnpm ni yarn).
- **Docker** con Docker Compose v2 (Docker Desktop en Windows/macOS). Solo PostgreSQL y Redis corren en contenedores; la API y la app corren en el equipo.
- **Expo Go** en el teléfono (iOS o Android), con el teléfono y el PC en la **misma red Wi-Fi**. No hace falta Android Studio ni Xcode.

## Backend

```bash
cd backend
cp .env.example .env
npm ci
npm run migration:run
npm run start:dev          # con recarga; para producción: npm run build && npm run start:prod
```

Todas las variables están documentadas en [backend/.env.example](backend/.env.example). La aplicación **no arranca** si falta alguna obligatoria o tiene un valor inválido, y lista todos los errores a la vez. Los valores de ejemplo coinciden con `docker-compose.yml` y son **solo para desarrollo local**.

### Comandos útiles

| Comando | Qué hace |
|---|---|
| `npm run start:dev` | API en modo desarrollo (recarga al guardar) |
| `npm run build` / `npm run start:prod` | Compila y ejecuta `dist/` |
| `npm run migration:run` / `migration:revert` / `migration:show` | Aplica, revierte o lista migraciones |
| `npm run migration:generate -- src/database/migrations/Nombre` | Genera una migración a partir de las entidades |
| `npm test` / `npm run test:cov` | Pruebas unitarias (con cobertura) |
| `npm run test:e2e` | Pruebas e2e contra PostgreSQL y Redis reales |
| `npm run lint` / `npm run format:check` | ESLint (reglas estrictas con tipos) y Prettier |

### API

**REST** (documentada en Swagger):

| Método y ruta | Descripción |
|---|---|
| `POST /auth/register` | Crea un usuario y devuelve un token de acceso |
| `POST /auth/login` | Intercambia correo y contraseña por un token |
| `GET /auth/me` | Usuario autenticado |
| `GET /health` | Estado de PostgreSQL y Redis |

**GraphQL** (`POST /graphql`, cabecera `Authorization: Bearer <token>`). El esquema se genera desde el código en [backend/src/schema.gql](backend/src/schema.gql).

| Operación | Descripción |
|---|---|
| `me` | Usuario autenticado |
| `accounts` / `account(id)` / `accountBalance(accountId)` | Cuentas del usuario, detalle y saldo |
| `balanceSummary(accountId)` | Saldo, total acreditado, total debitado y número de movimientos |
| `balanceHistory(accountId, days, timeZone)` | Saldo al cierre de cada día, del más antiguo al más reciente, de los últimos `days` días (1–366, hoy incluido). `timeZone` es un nombre IANA (`America/Santo_Domingo`) y decide dónde termina cada día. Nunca empieza antes del día en que se abrió la cuenta |
| `transactions(accountId, filter, pagination)` | Movimientos, del más reciente al más antiguo. Filtros: `type`, `from`, `to` (inclusivos). Paginación: `page` y `pageSize` (1–100, por defecto 20) |
| `createAccount(input)` | Abre una cuenta (`SAVINGS` o `CHECKING`, moneda `DOP` o `USD`) |
| `recordTransaction(input)` | Acredita o debita una cuenta, de forma atómica. Acepta `idempotencyKey` |

Ejemplo completo con `curl` (sintaxis bash; en PowerShell es más cómodo usar Swagger y Apollo Sandbox):

```bash
API=http://localhost:3000

TOKEN=$(curl -s $API/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"correct-horse-battery","fullName":"Ana Pérez"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')

curl -s $API/graphql -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"query":"mutation { createAccount(input:{name:\"Ahorros\",type:SAVINGS}) { id accountNumber balance } }"}'

# Con el id devuelto:
curl -s $API/graphql -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"query":"mutation { recordTransaction(input:{accountId:\"<ID>\",type:CREDIT,amount:\"1500.50\",idempotencyKey:\"deposito-0001\"}) { id balanceAfter } }"}'
```

Los montos son **cadenas decimales** (`"1500.50"`), nunca números. Errores de negocio con código estable en `extensions.code`: `INSUFFICIENT_FUNDS`, `NOT_FOUND`, `INVALID_AMOUNT`, `ACCOUNT_NOT_ACTIVE`, `BALANCE_LIMIT_EXCEEDED`, `LEDGER_BUSY`, `IDEMPOTENCY_CONFLICT`, `INVALID_DATE_RANGE`, `INVALID_PAGINATION`, `INVALID_HISTORY_RANGE`, `INVALID_TIME_ZONE`, `RATE_LIMITED`, `UNAUTHENTICATED`.

## App móvil

```bash
cd mobile
npm ci
npm start        # abre Expo: escanea el QR con Expo Go
```

- **Conexión con el backend.** La app lo encuentra sola: usa la dirección LAN del PC que sirve el bundle a Expo Go (puerto 3000). Si no hay host de Expo disponible, usa `10.0.2.2` en Android y `localhost` en iOS. Para ejecutarla en un emulador de Android, ver [Ejecución en Android Emulator](#ejecución-en-android-emulator-windows). Para apuntar a otro servidor, define `EXPO_PUBLIC_API_URL` (ver [mobile/.env.example](mobile/.env.example)); un build de release exige `https`.
- **Funciones.** Registro e inicio de sesión; lista de cuentas y creación; detalle con saldo y totales; movimientos con filtro por tipo y fechas (`AAAA-MM-DD`, ambos extremos inclusivos) y paginación de 20 en 20; registro de créditos y débitos, con el error *Fondos insuficientes* cuando el débito supera el saldo; evolución del saldo de una cuenta (7, 30 o 90 días) con gráfico de barras y cierre de cada día.
- **Sesión.** El token JWT vive en `expo-secure-store` (Keychain / Keystore), nunca en AsyncStorage. Al abrir la app se restaura si no ha expirado; al expirar, o si el servidor responde `UNAUTHENTICATED`, se cierra la sesión y se descarta la caché de datos de ese usuario.
- **Dinero exacto.** Los montos viajan y se muestran como cadenas decimales; la app nunca los convierte a `number`. La moneda de cada importe (`RD$` o `US$`) sale de la cuenta: mientras no se conoce, el detalle no muestra importes en lugar de suponer pesos.
- **Reintentos seguros.** Cada operación lleva una clave de idempotencia: si la conexión falla y el usuario reintenta *la misma* operación, el servidor la aplica una sola vez. Si cambia el monto o el tipo, es otra operación con otra clave. Los botones de envío ignoran un segundo toque mientras hay una petición en curso. Si una petición se pierde o agota su tiempo, **no se sabe si el servidor llegó a aplicarla**: la app lo dice ("no se pudo confirmar si la operación se registró"), pide revisar los movimientos antes de operar de nuevo y solo promete que no se duplicará si se reintenta *con los mismos datos y sin salir de la pantalla*, que es lo único que garantiza (la clave vive mientras la pantalla está abierta y la operación no cambia). Crear una cuenta no lleva clave: tras un fallo de red la app pide revisar la lista antes de reintentar.
- **Sin conexión y datos desactualizados.** La app registra el resultado de la **última comunicación** con el backend a partir de las peticiones reales (sin dependencias nuevas): si falla la red o se agota el tiempo (15 s por petición, sin reenvíos automáticos), aparece un aviso *Sin conexión con el servidor* con **Reintentar**; en cuanto una petición recibe respuesta, desaparece. No es un monitor en vivo: sin peticiones el estado no cambia, y la app no detecta por sí sola que se perdió la red. **Reintentar**, y volver a primer plano con el último intento fallido, vuelven a pedir lo que hay en pantalla. Si una actualización falla, los datos ya cargados **se conservan** y se avisa de que pueden no estar al día; nada se guarda en disco ni se encolan operaciones. Los errores se distinguen: fallo de red (`NETWORK`), respuesta HTTP 5xx o ilegible (`SERVER`, el servidor sí respondió) y errores de GraphQL con su código propio.
- **Diseño.** Identidad navy sobre blanco y grises claros, con tokens centralizados en `ui/theme` (ninguna pantalla define colores ni tamaños de letra sueltos), componentes genéricos en `ui/components` y estados de carga, vacío y error unificados. Los filtros de movimientos se pliegan para dar protagonismo al saldo.
- **Logo, icono y pantalla de inicio.** El logo de Qik se replica como vector (medido sobre el original, que es un JPG de 447 px demasiado pequeño para ampliarlo) con [mobile/scripts/generate-brand-assets.ps1](mobile/scripts/generate-brand-assets.ps1), que escribe en `mobile/assets` el icono, el icono adaptativo de Android (con su versión monocroma), el favicon, la imagen de la pantalla de inicio y el logo que se usa dentro de la app. El logo está pensado para fondo blanco, así que el icono, la pantalla de inicio y la pantalla de carga son blancos, y en el encabezado azul marino del inicio de sesión y del registro va sobre una ficha blanca. La configuración está en `mobile/app.json` y la pantalla de inicio nativa usa el plugin `expo-splash-screen`. **Expo Go no muestra ni el icono ni la pantalla de inicio de la app** (enseña los suyos): solo se ven en un build de la app; dentro de Expo Go el logo se ve en el inicio de sesión, el registro y la pantalla de carga. `mobile/src/brand-assets.spec.ts` comprueba que los archivos existen, sus dimensiones, que el icono no tiene transparencia (iOS lo exige), que conservan los tres azules del logo y que la marca queda dentro de la zona que Android no recorta.
- **Navegación sin datos ajenos.** Un usuario sin sesión solo ve el login. El cliente GraphQL (y su caché) se crea por sesión y se descarta al cerrarla.

### Ejecución en Android Emulator (Windows)

Alternativa al teléfono físico: el mismo flujo con Expo Go, dentro de un emulador de Android. No sustituye al método anterior ni cambia el código o la configuración del proyecto (no hace falta `expo prebuild` ni instalar un JDK).

**Requisitos (una sola vez)**

- **Android SDK** con *Android Emulator*, *platform-tools* (`adb`) y una imagen de sistema **x86_64** de **Android 15 (API 35), la versión probada**. Se instala con Android Studio (*SDK Manager* y *Device Manager*) o con la carga de trabajo de Android de Visual Studio.
- **Virtualización** activada en la BIOS y la característica de Windows *Plataforma del hipervisor de Windows*.
- **Un emulador (AVD)**, en Android Studio: *Device Manager → Create Device → Pixel 7 → Android 15 (API 35, x86_64)*. En *Advanced Settings* asígnale **RAM de 3072 MB como mínimo (4096 MB recomendados, si el PC lo permite)** y **almacenamiento interno de 8 GB o más**. Con menos, el emulador se ahoga (*Process system isn't responding*, el bundle se queda en 99 %) o no cabe Expo Go (~225 MB) y Expo falla con `failed to install … .apk`.

**Cada vez** (PowerShell, dos terminales además del emulador)

```powershell
# 0. Abre el emulador (Android Studio → Device Manager → ▶) y espera al escritorio de Android.
#    Ruta del SDK: Android Studio → "$env:LOCALAPPDATA\Android\Sdk"
#                  Visual Studio  → "C:\Program Files (x86)\Android\android-sdk"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"      # solo vale en esta terminal; no guarda nada
& "$env:ANDROID_HOME\platform-tools\adb.exe" devices     # debe listar "emulator-5554   device"

# 1. Infraestructura y backend (igual que en «Inicio rápido»; Docker Desktop abierto)
docker compose up -d
cd backend; npm run start:dev

# 2. Expo, en otra terminal: la primera vez instala Expo Go en el emulador y abre Qik
cd mobile
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
npm run android
```

Después se prueba todo igual que en el teléfono: registro, inicio de sesión, cuentas, saldos, movimientos y operaciones.

**Conexión con el backend**

- **Por defecto no hay nada que configurar.** La app usa la IP LAN del PC que anuncia Expo y el emulador la alcanza, igual que el teléfono. Sin la variable de abajo, el emulador y el teléfono comparten la misma configuración.
- **Alternativa independiente de la red** (IP cambiante, VPN): `10.0.2.2` es el alias del emulador para el `localhost` del PC. Solo para esa terminal: `$env:EXPO_PUBLIC_API_URL = "http://10.0.2.2:3000"` y `npx expo start --android --clear`.
- **No mezcles los dos métodos en una misma instancia de Expo con esa variable:** se incrusta en el bundle, así que un teléfono servido por esa instancia también recibiría `10.0.2.2`. Usa una terminal con la variable para el emulador y otra sin ella para el teléfono, y `--clear` al cambiar de una a otra.
- **Volver al modo normal en esa misma terminal:** `Remove-Item Env:EXPO_PUBLIC_API_URL` y arranca Expo limpiando la caché, con `npm start -- --clear` (teléfono) o `npm run android -- --clear` (emulador). Sin `--clear`, Metro puede reutilizar el bundle que ya lleva `10.0.2.2` incrustada.
- **No uses `--localhost`:** dentro del emulador `localhost` es el propio emulador, no el PC.

**Detener.** `Ctrl+C` en Expo y en el backend; cierra la ventana del emulador (o `adb emu kill`); `docker compose stop` (o `down`: ambos conservan los datos).

**Problemas frecuentes.** *Expo no encuentra `adb`*: define `ANDROID_HOME` en esa terminal. *`failed to install … .apk`*: falta almacenamiento en el AVD. *El bundle no termina de descargarse o aparece «Process system isn't responding»*: falta RAM en el AVD o en el PC; cierra programas y sube la RAM del AVD.

### Build nativo de Android (APK de depuración y de release)

Además de Expo Go, la app se puede compilar como APK nativo. **Expo Go sigue siendo el método principal y no cambia**: `android/` se genera a partir de `mobile/app.json` y no se versiona (`mobile/.gitignore`), y `npm start` / `npm run android` siguen funcionando igual.

**Qué se ha probado.** Todo en **Windows 11 con PowerShell**, con Expo SDK 58.1.2, React Native 0.88.2, Gradle 9.4.1 y AGP 9.2.1: APK de **depuración** `x86_64` (emulador) y `arm64-v8a` (Samsung S10, Android 9), y APK de **release** `arm64-v8a` instalado en el S10 y abierto **sin cable, sin Metro y sin el PC**. No se ha probado macOS, Linux, iOS, el formato App Bundle (`.aab`) ni la publicación en Google Play.

> **Las rutas de esta sección son las de ese equipo, no requisitos.** `C:\dev\qik-ledger` (repo de trabajo), `C:\q` (clon de compilación), `C:\Android\sdk`, `C:\Android\keys`, `C:\Android\gradle-init`, `C:\Android\q` y las unidades `X:` e `Y:` son ejemplos: cámbialas por las tuyas. Lo que sí importa es la **longitud** de la ruta del repo (ver [Rutas largas de Windows](#rutas-largas-de-windows-problema-conocido)) y que la clave y los scripts queden **fuera del repositorio**.

#### Identificador, permisos y copias de seguridad

- **Identificador de la app:** `dev.darlintorres.qikledger`, el mismo para Android (`android.package`) y para iOS (`ios.bundleIdentifier`), definido en `mobile/app.json`. Es un espacio de nombres propio (no `com.qik.*`, que pertenece a la empresa) y, una vez publicada una app en una tienda, ya no se puede cambiar. Expo Go lo ignora. `mobile/src/native-identifiers.spec.ts` comprueba que es válido y que las carpetas `android/` e `ios/` siguen sin versionarse.
- **Permisos y copias.** `mobile/app.json` retira con `android.blockedPermissions` los permisos que la app no usa (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`, `VIBRATE`, `USE_BIOMETRIC` y `USE_FINGERPRINT`) y desactiva las copias de seguridad automáticas de Android con `android.allowBackup: false` (el token de sesión no debe salir del dispositivo). En el APK de **release** comprobado, `aapt2` solo lista `INTERNET` y el permiso interno de la propia app (`DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`); no es depurable y el tráfico HTTP en claro queda bloqueado. El APK de **depuración** añade lo que necesitan las herramientas de desarrollo (HTTP en claro hacia Metro y el menú de desarrollo).

#### Requisitos (una sola vez)

- **JDK 17 o superior** (se usa el 21), que también aporta `keytool`.
- **Android SDK en una carpeta donde tu usuario pueda escribir**, con: plataforma 37.0, build-tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1 y platform-tools, y las licencias aceptadas (`sdkmanager --licenses`). El SDK que instala Visual Studio (`C:\Program Files (x86)\Android\android-sdk`) suele ser de solo lectura para un usuario normal (lo fue aquí): Gradle no puede descargar lo que falte y la compilación falla por permisos. En ese caso usa un SDK propio (por ejemplo `C:\Android\sdk`).
- **Variables, solo para la terminal en la que compilas** (no se guarda nada):

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\openjdk\jdk-21.0.8"
$env:ANDROID_HOME = "C:\Android\sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
```

#### Rutas largas de Windows (problema conocido)

CMake/Ninja compila el código nativo de React Native y escribe cada objeto en una ruta que **incluye la ruta real de las fuentes**. Si el directorio del objeto pasa de 259 caracteres, la compilación falla en `configureCMake…`/`buildCMake…` con errores de `mkdir`. Cifras medidas en **ese equipo** (dependen de la ruta del repo y de las dependencias instaladas, no son universales): el build de depuración `arm64-v8a` desde `C:\dev\qik-ledger` (19 caracteres) llegó a 259, justo en el límite. Para el de **release** (carpeta `RelWithDebInfo`, 9 caracteres más) se **estimó** 268 a partir de esa medida, por lo que fallaría (no se llegó a compilar así). Lo que funcionó, combinado:

1. **Carpeta de trabajo de CMake corta**, con un script de inicialización de Gradle (fuera del repo) y una unidad `Y:` creada con `subst` (la letra es arbitraria).
2. **En release, el repo clonado en una ruta muy corta** (aquí `C:\q`, de 4 caracteres): el directorio más largo quedó en 255 caracteres, con un margen de 4. Cada carácter extra en la ruta del clon resta uno de margen, y añadir dependencias con rutas largas también lo reduce: busca la ruta más corta posible.

Guarda estos scripts **fuera del repositorio**, por ejemplo en `C:\Android\gradle-init\`:

`staging.init.gradle` (esta es la parte que hace el trabajo):

```groovy
allprojects { p ->
  p.pluginManager.withPlugin('com.android.application') {
    p.android.externalNativeBuild.cmake.buildStagingDirectory = new File('Y:/')
  }
}
```

<details>
<summary><code>release-signing.init.gradle</code>: firma de release con una clave propia, sin contraseñas en el repo</summary>

Lee todo de variables de entorno de la sesión, sustituye la firma de depuración que trae el `build.gradle` generado, **rechaza** la clave de depuración y los almacenes ubicados en las carpetas de repositorio que le indiques (en el código, las de ese equipo: no detecta por sí solo cualquier repositorio), y aborta si el release no queda firmado con `qikRelease`. No imprime contraseñas. AGP 9 no admite crear firmas después de la evaluación, por eso la firma se crea al aplicarse el plugin y se asigna en `finalizeDsl`.

```groovy
allprojects { p ->
  p.pluginManager.withPlugin('com.android.application') {
    def need = { String n ->
      def v = System.getenv(n)
      if (v == null || v.trim().isEmpty()) {
        throw new GradleException("Falta la variable de entorno ${n}: no se firma release sin clave propia (la firma debug no esta permitida).")
      }
      return v
    }
    def storePath = need('QIK_RELEASE_STORE_FILE')
    def storePass = need('QIK_RELEASE_STORE_PASSWORD')
    def keyAlias  = need('QIK_RELEASE_KEY_ALIAS')
    def keyPass   = need('QIK_RELEASE_KEY_PASSWORD')

    def ks = new File(storePath)
    if (!ks.isFile()) {
      throw new GradleException("El almacen de claves no existe: ${ks.name}")
    }
    def canon = ks.canonicalPath.toLowerCase().replace('/', '\\')
    if (ks.name.toLowerCase().contains('debug') || keyAlias == 'androiddebugkey') {
      throw new GradleException('Se rechaza la clave debug para una compilacion release.')
    }
    // ESPECIFICO DE ESTE ENTORNO: c:\q\ (clon de compilacion) y c:\dev\ (repo de trabajo).
    // Sustituyelas por las carpetas de TUS repositorios o clones; no son un requisito general.
    if (canon.startsWith('c:\\q\\') || canon.startsWith('c:\\dev\\')) {
      throw new GradleException('El almacen de claves no debe estar dentro de un repositorio o clon.')
    }

    def cfg = p.android.signingConfigs.maybeCreate('qikRelease')
    cfg.storeFile = ks
    cfg.storePassword = storePass
    cfg.keyAlias = keyAlias
    cfg.keyPassword = keyPass

    p.extensions.getByName('androidComponents').finalizeDsl { ext ->
      ext.buildTypes.getByName('release').signingConfig = ext.signingConfigs.getByName('qikRelease')
    }
  }
}
gradle.taskGraph.whenReady { graph ->
  if (graph.allTasks.any { it.name.toLowerCase().contains('release') }) {
    def rel = rootProject.findProject(':app')?.android?.buildTypes?.getByName('release')
    def sc = rel?.signingConfig
    println "[release-signing] firma del release -> config='${sc?.name}' alias='${sc?.keyAlias}' almacen='${sc?.storeFile?.name}'"
    if (sc == null || sc.name != 'qikRelease') {
      throw new GradleException('El release no usa la firma qikRelease; se aborta.')
    }
  }
}
```

</details>

**Diferencias entre lo documentado y lo que se probó:**

- `staging.init.gradle`: aquí solo está la parte que hace el trabajo. El archivo probado añadía un bloque de diagnóstico (solo imprimía datos de la tarea `[x86_64]`, sin efecto en la compilación).
- `release-signing.init.gradle`: el código es el probado; solo se añadió el comentario de las rutas específicas del entorno. Esas dos rutas (`c:\q\` y `c:\dev\`) son las de ese equipo y hay que cambiarlas por las tuyas.
- La **lectura de la contraseña con `Read-Host -AsSecureString`** (más abajo) se comprobó de forma aislada, pero no es el mecanismo exacto con el que se compiló la prueba. El resto de comandos (`keytool` con `:env`, `gradlew`, `apksigner`, `aapt2`) son los ejecutados.

#### APK de depuración

El APK de depuración **no lleva el JavaScript dentro**: lo descarga de Metro en el PC, así que solo funciona con el PC conectado. Probado con la app en el repo `C:\dev\qik-ledger`:

```powershell
cd C:\dev\qik-ledger\mobile
npm ci
npx expo prebuild --platform android --no-install    # genera mobile/android (no se versiona)
git restore package.json                             # prebuild reescribe scripts y escapes de package.json: revierte para no romper Expo Go (descarta también cambios propios en ese archivo)

# Unidades temporales: X: es la RAÍZ del repo (no mobile/: el autolinking busca package.json), Y: es la carpeta de trabajo de CMake
subst X: C:\dev\qik-ledger
subst Y: C:\Android\q
try {
  cd X:\mobile\android
  .\gradlew.bat -I C:\Android\gradle-init\staging.init.gradle -PreactNativeArchitectures=arm64-v8a assembleDebug
} finally { cd C:\; subst Y: /D; subst X: /D }
```

- **Una ABI por compilación**: `arm64-v8a` para un teléfono real, `x86_64` para el emulador. Compilar solo una evita construir las demás y reduce el tiempo (`arm64-v8a` es la que da las rutas más largas).
- **Salida:** `mobile\android\app\build\outputs\apk\debug\app-debug.apk`. Instálalo con `adb install -r app-debug.apk`.
- **Para usarlo:** backend en marcha, `adb reverse tcp:8081 tcp:8081` (Metro) y `adb reverse tcp:3000 tcp:3000` (API), y Metro con la URL del backend incrustada: `$env:EXPO_PUBLIC_API_URL = 'http://localhost:3000'; npx expo start --port 8081 --clear`. Después abre la app en el dispositivo.

#### APK de release (sin Metro ni PC)

**1. Clon corto y preparación nativa.** Compila desde un clon aparte en una ruta muy corta, para no ensuciar tu repo de trabajo:

```powershell
git clone "<url-de-este-repositorio>" C:\q            # sustituye el marcador por la URL real
cd C:\q\mobile
npm ci
npx expo prebuild --platform android --no-install
git restore package.json                             # revierte los cambios laterales de prebuild (en un clon nuevo no hay cambios propios que perder)
```

Antes de compilar, comprueba en `android\app\src\main\AndroidManifest.xml` que aparecen los seis permisos con `tools:node="remove"`, `android:allowBackup="false"` y que **no** hay `usesCleartextTraffic` en el manifiesto principal (solo existe en los de depuración).

**2. Clave de firma (una sola vez).** Genérala **fuera del repositorio y fuera de cualquier carpeta sincronizada** (OneDrive, Google Drive, Dropbox…), con permisos solo para tu usuario. `.gitignore` ya excluye `*.p12`, `*.jks` y `*.key`, pero no confíes solo en eso: la clave no debe estar nunca dentro de un repositorio.

```powershell
New-Item -ItemType Directory C:\Android\keys
icacls C:\Android\keys /inheritance:r /grant:r "$(whoami):(OI)(CI)F"

# Contraseña larga y aleatoria, generada y guardada en un gestor de contraseñas.
# Se lee sin eco y solo vive en esta terminal. No la escribas dentro de un comando:
# quedaría en el historial de PowerShell y visible en la lista de procesos.
$s = Read-Host "Contraseña del almacén" -AsSecureString
$env:QIK_RELEASE_STORE_PASSWORD = [Net.NetworkCredential]::new('', $s).Password

& "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -storetype PKCS12 `
  -keystore C:\Android\keys\qik-release.p12 -alias qik-release `
  -keyalg RSA -keysize 4096 -validity 10000 `
  -dname "CN=Qik Banco Digital, O=<tu nombre>" `
  -storepass:env QIK_RELEASE_STORE_PASSWORD -keypass:env QIK_RELEASE_STORE_PASSWORD

& "$env:JAVA_HOME\bin\keytool.exe" -list -v -keystore C:\Android\keys\qik-release.p12 `
  -storepass:env QIK_RELEASE_STORE_PASSWORD    # anota la huella SHA-256 del certificado

Remove-Item Env:QIK_RELEASE_STORE_PASSWORD     # la contraseña ya no se queda en la sesión
```

`-storepass:env` y `-keypass:env` leen la contraseña de la variable, así que no aparece en la línea de comandos. En PKCS12 la contraseña de la clave y la del almacén son la misma.

> **Protege la clave y haz copia de seguridad.** La **contraseña va en un gestor de contraseñas** (cifrado), nunca en un archivo de texto, ni junto a la clave, ni en un chat, un correo o una nota. El **`.p12` se copia aparte**, a un medio externo tuyo y cifrado si es posible (por ejemplo, un USB cifrado), sin sincronización automática a la nube. Comprueba que la copia abre con `keytool -list` y que el hash coincide. Una copia en el mismo disco no protege de un fallo del disco ni de un robo; guardar la clave y su contraseña en el mismo sitio y sin cifrar anula la protección de la contraseña. **Si pierdes la clave no podrás publicar actualizaciones que se instalen sobre la app.** Nunca subas la clave ni la contraseña a Git.

**3. Compilar.** La URL del backend es **obligatoria y debe ser `https`** (ver abajo) y se incrusta en el JavaScript al compilar. Las variables de firma viven solo en esta terminal y se limpian al terminar; `--no-daemon` hace que Gradle use un proceso de un solo uso que termina con la compilación y no conserva las variables en segundo plano. La contraseña se vuelve a pedir sin eco (cópiala desde tu gestor de contraseñas; no la leas de un archivo de texto):

```powershell
$s = Read-Host "Contraseña del almacén" -AsSecureString
$pw = [Net.NetworkCredential]::new('', $s).Password

subst Y: C:\Android\q
try {
  $env:EXPO_PUBLIC_API_URL = "https://api.tu-dominio.example"    # tu backend real, con https
  $env:QIK_RELEASE_STORE_FILE = "C:\Android\keys\qik-release.p12"
  $env:QIK_RELEASE_KEY_ALIAS = "qik-release"
  $env:QIK_RELEASE_STORE_PASSWORD = $pw
  $env:QIK_RELEASE_KEY_PASSWORD = $pw
  cd C:\q\mobile\android
  .\gradlew.bat --no-daemon `
    -I C:\Android\gradle-init\staging.init.gradle `
    -I C:\Android\gradle-init\release-signing.init.gradle `
    -PreactNativeArchitectures=arm64-v8a assembleRelease
} finally {
  cd C:\; subst Y: /D
  Remove-Item Env:QIK_RELEASE_STORE_FILE, Env:QIK_RELEASE_KEY_ALIAS, Env:QIK_RELEASE_STORE_PASSWORD, Env:QIK_RELEASE_KEY_PASSWORD, Env:EXPO_PUBLIC_API_URL -ErrorAction SilentlyContinue
  $pw = $null; $s = $null
}
```

Conviene ejecutar antes el mismo comando con `--dry-run` (no compila): debe imprimir `[release-signing] firma del release -> config='qikRelease' ...`. La compilación real tardó unos 7 minutos. Si falla por rutas largas, por R8 o por la firma, **no improvises**: revisa el error con las secciones anteriores.

**4. Verificar el APK.** Está en `C:\q\mobile\android\app\build\outputs\apk\release\app-release.apk` (unos 25 MB para una ABI):

```powershell
$bt = "$env:ANDROID_HOME\build-tools\37.0.0"
$apk = "C:\q\mobile\android\app\build\outputs\apk\release\app-release.apk"
& "$bt\apksigner.bat" verify --verbose --print-certs $apk   # la huella SHA-256 debe ser la de TU clave, no la de depuración
& "$bt\aapt2.exe" dump permissions $apk                     # solo INTERNET y el permiso interno de la app
& "$bt\aapt2.exe" dump badging $apk                         # sin "application-debuggable"; native-code arm64-v8a; targetSdkVersion 36
```

En la prueba también se comprobó que `assets/index.android.bundle` es bytecode de Hermes (empieza por `C6 1F BC 03`), que `lib/` solo contiene `arm64-v8a` y que el manifiesto no declara `usesCleartextTraffic` ni `debuggable`. La firma es **solo v2**, que es lo que genera AGP con `minSdk 24` y que Android 9 acepta.

**5. Instalar y probar.** `adb install app-release.apk`. Si había una app de depuración con el mismo identificador (firma distinta), desinstálala antes con `adb uninstall dev.darlintorres.qikledger`: se pierde solo la sesión guardada en el teléfono. La app arranca sin Metro, sin `adb reverse` y sin el PC.

#### HTTPS y backend

- **Un build de release exige `https`.** `mobile/src/config/api-url.ts` rechaza `http:` (lo comprueba `api-url.spec.ts`) y el módulo de configuración lanza un error al cargarse si `EXPO_PUBLIC_API_URL` falta o no es `https`, así que la app no llega a arrancar (por diseño; este fallo concreto no se ha provocado en un dispositivo). La variable se incrusta en el bundle **al compilar**: cambiar de servidor exige recompilar.
- **El backend de este repositorio habla HTTP**: en producción debe ir detrás de un proxy que termine TLS (ver [Seguridad](#seguridad)). **Este repositorio no incluye un despliegue**, así que todavía no hay una URL de producción.
- **La prueba de release se hizo con `https://release-test.invalid`**, un dominio reservado que nunca resuelve, solo para comprobar que la app arranca sola y muestra *«No se pudo conectar con el servidor. Revisa tu conexión.»*. **No es una URL de producción y con ella no se puede iniciar sesión**: el inicio de sesión, las cuentas y el aviso *Sin conexión con el servidor* de la sesión iniciada no se han probado en el APK de release.

#### Limitaciones del build nativo

- Una sola ABI por compilación; el APK de release de prueba es solo `arm64-v8a` (teléfonos recientes). Para un emulador x86_64 hay que compilar otro.
- `android.versionCode` no está definido en `app.json` (se usa 1): para instalar una actualización encima, súbelo antes de compilar.
- R8 (minificación) está activo en release, como trae la plantilla de Expo; el APK probado arranca y funciona con él.
- Sin App Bundle ni publicación en tiendas; sin integración continua.

## Pruebas

Las pruebas e2e del backend usan una base **aislada** (`qik_ledger_test`, creada por `docker/postgres/init.sql`) y la base lógica 1 de Redis, así que nunca tocan los datos de desarrollo. Necesitan la infraestructura levantada (`docker compose up -d`); aplican las migraciones por sí solas.

```bash
# Backend
cd backend
npm test                 # unitarias: 619
npm run test:cov         # cobertura de las unitarias: ver «Cobertura del backend»
npm run test:e2e         # e2e: 391, incluye concurrencia, caché, bloqueos, límites e historial de balance
npm run lint && npm run format:check
npx tsc --noEmit

# Móvil
cd mobile
npm test                 # 541 pruebas
npm run test:cov
npm run typecheck && npm run lint && npm run format:check
```

### Cobertura del backend

`npm run test:cov` mide **solo las pruebas unitarias** (619 en 35 suites) y reporta **70,1 %** de sentencias (81,1 % de ramas, 55,6 % de funciones y 70,4 % de líneas). El total es más bajo que la cobertura de la lógica de negocio porque incluye capas de adaptación que se verifican contra servicios reales y no con dobles:

| Capa | Cobertura unitaria | Cómo se verifica |
|---|---|---|
| Dominio y casos de uso de `ledger`, `accounts` y `auth` | ≈ 95–100 % | Unitarias con repositorios en memoria, sin base de datos |
| Caché Redis, límites de frecuencia, logs y configuración | ≈ 98–100 % | Unitarias, y además e2e con Redis real |
| Repositorios TypeORM, unidad de trabajo, resolvers GraphQL, controladores REST, entidades y filtros de errores | 0–65 % (varios archivos al 0 %) | Pruebas e2e |

Las **391 pruebas e2e** (14 suites, `npm run test:e2e`) levantan la aplicación NestJS completa contra PostgreSQL y Redis reales y la ejercitan por HTTP con Supertest: consultas SQL, restricciones y migraciones, transacciones y bloqueos, resolvers, guards y mapeo de errores. Verifican la **integración entre capas**, que una prueba unitaria con dobles no puede comprobar. No están instrumentadas para cobertura, así que **no suman al porcentaje anterior** y no deben leerse como cobertura de líneas.

Qué se prueba, además de lo habitual:

- **Concurrencia del ledger.** Con saldo 100.00, 20 débitos simultáneos de 10.00: exactamente 10 se aplican, 10 fallan con `INSUFFICIENT_FUNDS`, el saldo final es 0 y coincide con la suma de los movimientos.
- **Carrera de la caché.** Una lectura iniciada antes de una escritura no puede repoblar la caché con datos antiguos (con Redis real, intercalado determinista y pruebas con semillas).
- **Autorización.** Un usuario nunca ve ni toca cuentas ajenas, tampoco a través de la caché.
- **Historial de balance.** Con PostgreSQL real y fechas elegidas: el saldo arrastrado en días sin movimientos, el saldo de apertura, que nunca empiece antes de la cuenta, el corte de día en 7 zonas horarias contrastado con un cálculo independiente (ICU), importes de hasta el máximo de `BIGINT` sin perder un centavo, y que cada respuesta sea una instantánea coherente aunque se estén escribiendo movimientos a la vez.
- **Idempotencia, `lock_timeout`, pool de conexiones y límites de frecuencia**, cada uno con su suite.
- **Móvil.** Validaciones, estados de carga/error/vacío, filtros, paginación, reintentos con la misma clave de idempotencia y flujos completos de punta a punta con el navegador real.

## Arquitectura

```
 App móvil (Expo)  ──GraphQL + JWT──▶  API NestJS  ──TypeORM──▶  PostgreSQL 16
        │                                  │  ▲
        └──────REST (login/registro)───────┘  └──ioredis──▶  Redis 7
                                              (caché de lectura, límites de frecuencia)
```

Monolito modular. Cada módulo de negocio tiene cuatro capas con dependencias hacia adentro:

```
backend/src/
├── modules/
│   ├── auth/  users/  accounts/  ledger/
│   │     ├── domain/           reglas puras (sin Nest ni TypeORM) y puertos (interfaces)
│   │     ├── application/      casos de uso: orquestan y dependen solo de los puertos
│   │     ├── infrastructure/   TypeORM, Redis y decoradores de caché que implementan los puertos
│   │     └── presentation/     resolvers GraphQL, controladores REST, DTOs
├── cache/  rate-limit/  logging/  health/  config/  database/  common/
mobile/src/
├── api/  auth/  connectivity/  domain/  hooks/  navigation/  config/
├── screens/        pantallas: orquestan datos y estado; solo definen la disposición
├── components/     piezas de dominio reutilizables (cuenta, movimiento, filtros, marco de acceso)
└── ui/             sistema de diseño: theme/ (colores, tipografía, espaciado) y components/ (Button, TextField…)
```

La regla de saldo suficiente, por ejemplo, vive en el dominio y se prueba sin base de datos. Pruebas de arquitectura (`ledger-architecture.spec.ts`) vigilan las garantías críticas: el código que decide dinero nunca lee la caché, la invalidación ocurre después del commit, la autorización no se sirve desde la caché y el ledger es solo de inserción.

## Decisiones de diseño

- **Dinero exacto.** Se guarda como **entero en centavos** (`BIGINT`) y viaja por la API como **cadena decimal**. Nunca `float`: `0.1 + 0.2 !== 0.3`, y GraphQL `Int` es de 32 bits. El valor `Money` del dominio usa `bigint`.
- **Atomicidad.** Cada crédito o débito es **una transacción** de base de datos: bloquea la fila de la cuenta (`SELECT … FOR UPDATE`, filtrada por dueño), valida, inserta el movimiento y actualiza el saldo. El bloqueo serializa las operaciones sobre la misma cuenta. `CHECK (balance >= 0)` y `CHECK (amount > 0)` son una segunda barrera por si algún código fallara.
- **`lock_timeout`.** Una operación que espera demasiado por otra sobre la misma cuenta falla con `LEDGER_BUSY` (seguro de reintentar con la misma clave de idempotencia) en vez de colgarse. El pool de conexiones y sus tiempos son configurables.
- **Idempotencia.** `recordTransaction` acepta `idempotencyKey`; la restricción `UNIQUE (account_id, idempotency_key)` garantiza que un reintento devuelve el movimiento original sin crear otro. Reutilizar la clave con datos distintos da `IDEMPOTENCY_CONFLICT`.
- **Libro inmutable.** Los movimientos no se editan ni se borran: un *trigger* rechaza `UPDATE` y `DELETE`. Cada movimiento guarda `balance_after`. El saldo de la cuenta es un dato denormalizado; la fuente de verdad es el ledger.
- **Historial de balance sin datos nuevos.** La evolución del saldo se **reconstruye del ledger**, sin migración ni tabla extra: el cierre de un día es el `balance_after` del último movimiento hasta ese momento, y un día sin movimientos conserva el saldo del anterior. Es exacto porque los movimientos se anexan con la cuenta bloqueada (`FOR UPDATE`) y se sellan con `clock_timestamp()`, así que el orden de creación es el orden de los saldos. La consulta es **una sola sentencia** (una única instantánea coherente) y aritmética entera en PostgreSQL: ningún importe pasa por un `number`. Los días se cortan en la **zona horaria del dispositivo**, y no se inventan saldos de días anteriores a la apertura de la cuenta.
- **Caché Redis solo de lecturas derivadas** (`balanceSummary` y lista de cuentas). El saldo **nunca** se valida contra la caché. Es *cache-aside* con TTL corto y estas garantías:
  - **Invalidación después del commit**, nunca dentro de la transacción.
  - **Sin repoblado con datos antiguos:** cada clave tiene un contador de versión; el lector lo lee antes de consultar la base y solo guarda su resultado si la versión no cambió (comparación y escritura atómicas en un script Lua).
  - **Degradación:** si Redis falla o tarda, las lecturas van directo a PostgreSQL y un fallo de invalidación nunca convierte una escritura exitosa en error. Los reintentos de invalidación tienen límite, se deduplican por clave y el TTL es el último mecanismo de consistencia.
  - La autorización (`findByIdAndOwner`) **nunca** se cachea.
- **Paginación por offset** (`page`/`pageSize` + `totalCount`): simple y suficiente con filtros por fecha y tipo. Cursor queda como mejora.
- **Fechas.** `to` es inclusivo; el índice `(account_id, created_at DESC, id DESC)` sirve el listado.
- **Errores consistentes.** Los errores de negocio llevan un código estable; los inesperados se enmascaran como `Internal server error` en producción.
- **Logs estructurados.** JSON por línea (pino) con id de petición y usuario; sin cabeceras, cuerpos ni *query strings*. Contraseñas, tokens y cabeceras de autorización se redactan siempre.

## Seguridad

- **Contraseñas** con bcrypt (cost 12 por defecto; mínimo 12 en producción). bcrypt solo lee los primeros 72 **bytes**, por eso el límite se valida en bytes UTF-8.
- **JWT HS256** fijado explícitamente, con `sub` UUID y expiración (1 h por defecto). Sin *refresh tokens*.
- **`JWT_SECRET` en producción** debe ser aleatorio y criptográficamente seguro, con al menos 32 bytes de entropía. La aplicación solo comprueba 32 caracteres como mínimo, lo cual **no garantiza** aleatoriedad. Genéralo con una fuente segura, nunca a mano:
  ```bash
  openssl rand -hex 32
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  ```
  El valor de ejemplo de `.env.example` se rechaza cuando `NODE_ENV=production`.
- **Autorización por propiedad.** Todas las consultas filtran por el usuario del token; ningún argumento lleva un id de usuario. Pedir una cuenta ajena devuelve `NOT_FOUND`, no `FORBIDDEN`, para no revelar qué cuentas existen. Los errores de login son genéricos (no distinguen correo desconocido de contraseña incorrecta).
- **Límites de frecuencia.** Por **IP** en `/auth/register` y `/auth/login` (`AUTH_RATE_LIMIT`, `AUTH_RATE_TTL_SECONDS`; contador en memoria de cada instancia) y por **usuario** en `createAccount` y `recordTransaction` (`USER_RATE_LIMIT`, `USER_RATE_TTL_SECONDS`; compartido entre instancias a través de Redis y, si Redis cae, en memoria: nunca se desactiva). Los máximos y mínimos son más estrictos en producción.
- **En producción** Swagger, la introspección de GraphQL y los stack traces están desactivados. `NODE_ENV` es obligatorio y no tiene valor por defecto, para que un entorno sin configurar nunca arranque con el comportamiento de desarrollo.
- **Validación de entrada** estricta (`whitelist` y `forbidNonWhitelisted`), `CHECK` en la base de datos y migraciones versionadas (`synchronize: false`).
- **Móvil.** Token en el almacén seguro del sistema, mensajes de error propios (nunca el texto del servidor) y `https` obligatorio en builds de release. En el APK de release de Android no hay copias de seguridad automáticas, el único permiso de sistema que pide es `INTERNET`, no es depurable y el HTTP en claro está bloqueado; la clave de firma vive fuera del repositorio (ver [Build nativo de Android](#build-nativo-de-android-apk-de-depuración-y-de-release)).
- **HTTPS.** La API habla HTTP; en producción debe ir detrás de un proxy que termine TLS.

## Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| `docker compose up` falla porque el puerto 5432 o 6379 está ocupado | Cambia los puertos del host: `POSTGRES_PORT=55432 REDIS_PORT=56379 docker compose up -d` (en PowerShell: ` $env:POSTGRES_PORT='55432'; $env:REDIS_PORT='56379'; docker compose up -d `) y ajusta `DB_PORT` y `REDIS_PORT` en `backend/.env` (las pruebas e2e también los leen de ese archivo). |
| La API no arranca y lista errores de variables | Es lo esperado: falta o es inválida una variable de `backend/.env`. Compárala con `.env.example`. |
| Las pruebas e2e fallan con `database "qik_ledger_test" does not exist` | El volumen de PostgreSQL se creó antes de que existiera `init.sql`. Recréalo (**borra los datos de desarrollo**): `docker compose down -v && docker compose up -d`. |
| Expo Go no conecta con el backend | Teléfono y PC en la misma Wi-Fi; abre el puerto 3000 en el firewall (PowerShell como administrador: `New-NetFirewallRule -DisplayName "Qik API" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow`); desactiva VPN. Si el PC tiene adaptadores virtuales (Hamachi, ZeroTier, Radmin), Expo puede anunciar la IP equivocada: fija la correcta con `REACT_NATIVE_PACKAGER_HOSTNAME=<ip-del-pc>` antes de `npm start`. Como alternativa, define `EXPO_PUBLIC_API_URL=http://<ip-del-pc>:3000` en `mobile/.env` y reinicia con `npm start -- --clear`. |
| Emulador de Android | Ver [Ejecución en Android Emulator](#ejecución-en-android-emulator-windows): por defecto usa la IP LAN que anuncia Expo, igual que el teléfono; `10.0.2.2` es la alternativa independiente de la red. |
| Compilar el APK falla en `configureCMake…` o `buildCMake…` con errores de `mkdir` o de ruta demasiado larga (Windows) | El directorio de los objetos nativos pasa de 259 caracteres. Usa la carpeta de trabajo corta `Y:` y, en release, un clon en una ruta muy corta: ver [Rutas largas de Windows](#rutas-largas-de-windows-problema-conocido). |
| Compilar el APK falla por permisos al instalar o aceptar componentes del SDK | El SDK es de solo lectura para tu usuario (el de Visual Studio suele serlo). Usa un SDK propio, con las licencias aceptadas, y apunta `ANDROID_HOME` a él en esa terminal. |
| `npm start` pregunta por actualizar Expo Go | Actualiza Expo Go en el teléfono: el SDK del proyecto es el 58. |
| Empezar de cero | `docker compose down -v` borra los datos; luego `docker compose up -d` y `npm run migration:run`. |

## Alcance y limitaciones

Decisiones tomadas a propósito para acotar el alcance:

- Una moneda por cuenta, sin conversión de divisas.
- Solo *access token* (sin *refresh tokens*): al expirar, el usuario inicia sesión de nuevo.
- Paginación por offset (cursor sería la mejora natural en un historial muy grande).
- Sin tope de cuentas por usuario, sin cierre de cuentas ni roles de administrador: el dueño registra créditos y débitos sobre sus propias cuentas, como simulación de depósitos y retiros.
- Los límites de frecuencia son de ventana fija; con Redis caído se aplican por instancia. El límite por IP de `/auth` es siempre por instancia y usa `req.ip`: detrás de un proxy hay que configurar `trust proxy`.
- Las lecturas GraphQL no tienen límite de frecuencia ni de complejidad o profundidad de consulta.
- La app móvil está pensada para Expo Go en dispositivos; la versión web no está soportada (el backend no habilita CORS). También se puede compilar un APK nativo de Android (ver [Build nativo de Android](#build-nativo-de-android-apk-de-depuración-y-de-release)), pero el de release necesita un backend con `https`, que este repositorio no despliega.
- Sin CI/CD, despliegue ni observabilidad centralizada (fuera del alcance del reto): los logs salen por stdout.
