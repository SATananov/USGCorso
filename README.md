# USGCorso

**[React Native](https://reactnative.dev/) Regular Exam Project at [SoftUni](https://softuni.bg/)**

**Author:** Stefan Tananov

**SoftUni username:** `tanashi`

USG Corso is an Android application for Cane Corso owners, enthusiasts and people who want reliable breed information in one place. Built with [React Native](https://reactnative.dev/), [Expo](https://expo.dev/) and [Supabase](https://supabase.com/), it combines personal dog profiles, community content, educational materials, useful places and practical mobile tools.

This is the exam edition of an ongoing project, developed for the **SoftUni React Native Regular Exam**. It is intended to grow into part of the [USG Cane Corso Platform](https://usg-cane-corso-platform.com/) — a cultural and educational initiative, not a dog-selling marketplace.

**APK:** [Download USGCorso 1.0.1](https://github.com/SATananov/USGCorso/releases/download/softuni-v1.0.1/USGCorso_1.0.1_SoftUni.apk) · [Release page](https://github.com/SATananov/USGCorso/releases/tag/softuni-v1.0.1)

**Copy APK link**

Copy the link below and send it to your Android device.

```
https://github.com/SATananov/USGCorso/releases/download/softuni-v1.0.1/USGCorso_1.0.1_SoftUni.apk
```

**Scan to download**

Scan the QR code with your Android phone to download USG Corso directly.

<img src="docs/images/apk-download-qr.png" alt="Scan to download USGCorso APK" width="140" />

> [!NOTE]
> **SoftUni Exam Demonstration**
>
> A dedicated SoftUni Demonstration was developed specifically for the exam, following the required assessment categories and using the application's real authentication and protected functionality.
>
> Guest access is an intentional design choice for the future public application, allowing access to educational content without registration.
>
> This differs from the specification's literal signed-out navigation requirement.

## SoftUni Demo Accounts

| Account | Email | Password |
| --- | --- | --- |
| Demo User | `SoftUniUser@demo.com` | `SoftUniUser123!@#` |
| Demo Administrator | `SoftUniAdmin@demo.com` | Available privately from the author |

Both accounts were created specifically for SoftUni exam evaluation and contain test data only.

The Demo User account provides access to the regular authenticated application features. The Demo Administrator account allows evaluation of administration and moderation functionality.

Please use temporary records when testing create, edit and delete operations. These accounts are intended for exam evaluation and will be retired after the exam.

## Jump to

Select a section to expand it. Select its title again to close it.

<a id="examiner-quick-start"></a>
<details>
<summary>Examiner Quick Start</summary>

1. Download [USGCorso_1.0.1_SoftUni.apk](https://github.com/SATananov/USGCorso/releases/download/softuni-v1.0.1/USGCorso_1.0.1_SoftUni.apk) from the [official GitHub release](https://github.com/SATananov/USGCorso/releases/tag/softuni-v1.0.1).
2. Install it on an Android phone or emulator and open **USG Corso**. The release APK runs without Metro.
3. Complete the 3D intro and tap **Continue**. On the welcome screen, choose **SoftUni Demo** to open the 01–06 examiner menu. Signed-in demo users can reopen it with the floating **SOFTUNI** button.
4. Choose a section to follow its walkthrough. Examiner access details are in [SoftUni Demonstration](#softuni-demonstration).

Supabase features require an internet connection. For full emulator setup, see [Android Studio — Setup & Run](#android-studio-setup-and-run) and the [Examiner Guide](EXAMINER_GUIDE.md).

</details>

<a id="download-android-apk"></a>
<details>
<summary>Download Android APK</summary>



The exam release is **USG Corso 1.0.1** (`com.usgcorso.mobile`, Android `versionCode` 6, EAS profile `examOta`).

- [Download USGCorso_1.0.1_SoftUni.apk](https://github.com/SATananov/USGCorso/releases/download/softuni-v1.0.1/USGCorso_1.0.1_SoftUni.apk)
- [GitHub release page](https://github.com/SATananov/USGCorso/releases/tag/softuni-v1.0.1)
- SHA-256: `21A060AA918CBB14242505817C6D57133C1355E9C927ED1A616BD82F67FAC667`

The release URLs returned HTTP 200, and the APK downloaded from GitHub matched the original SHA-256. The APK was built from an earlier source revision than the current documentation; its release details identify that build. It uses the original EAS signing certificate. Android APKs require a phone or emulator; they do not run directly on Windows.

**Build details:** The APK was built from source commit `9abdad6ba8a7a90cd4da46195dd03d62929a1ec0`. This is separate from later documentation changes on `main`. The release build used version `1.0.1` and version code `6`; the current source `app.json` says version code `5`, which the `examOta` profile overrides to `6`. `package.json` currently reports `1.0.0`.

</details>

<a id="softuni-demonstration"></a>
<details>
<summary>SoftUni Demonstration</summary>

The demo menu groups the exam walkthrough into six sections. It uses the normal application sign-in flow and does not bypass authentication.

| Section | What to inspect |
| --- | --- |
| 01 — Navigation | Main tabs, public Knowledge list and item details |
| 02 — Authentication | Sign-in, registration, session persistence and protected routes |
| 03 — Data operations | My Corso and My Materials records, including supported create, edit, delete and refresh flows |
| 04 — Forms | Registration, material forms and validation feedback |
| 05 — Mobile features | Camera and image selection, OCR, location and map features (permissions/device dependent) |
| 06 — Build & presentation | Repository, README and APK distribution; this is an extra presentation section |

The dedicated exam accounts are temporary and intended for evaluation only. They use experimental data; do not enter personal information. Sign out before switching accounts.

Contact the project author privately for temporary examiner access. Use only disposable test data and sign out before switching accounts.

</details>

<a id="android-studio-setup-and-run"></a>
<details>
<summary>Android Studio Setup and Run</summary>

### Run the Published APK — Recommended for Examiners

1. Install [Android Studio](https://developer.android.com/studio) with Android SDK, Platform Tools (`adb`) and Android Emulator.
2. In **Device Manager**, create and start a phone AVD with a compatible x86_64 system image. Complete device setup and wait for boot.
3. Download the official APK linked above.
4. In PowerShell, confirm the emulator serial and boot state:

```powershell
adb devices -l
$serial = 'emulator-XXXX' # Replace with the serial listed above
adb -s $serial shell getprop sys.boot_completed
```

The boot property should return `1`. Install by dragging the APK onto the running emulator, or use:

```powershell
$apk = Join-Path $HOME 'Downloads\USGCorso_1.0.1_SoftUni.apk'
adb -s $serial install $apk
adb -s $serial shell am start -n com.usgcorso.mobile/.MainActivity
```

The release APK is standalone and needs no Metro server. Open **Continue**, then **SoftUni Demo**. Internet is required for Supabase-backed content. Use a test device or emulator: a development build may use a different signing certificate but the same package name, which can prevent an in-place update. Check before replacing an installation; uninstalling can erase local data.

### Run From Source — Development

Requirements: [Git](https://git-scm.com/docs), [Node.js](https://nodejs.org/) and [npm](https://docs.npmjs.com/), [Visual Studio Code](https://code.visualstudio.com/docs), [Android Studio](https://developer.android.com/studio) with Android SDK and Platform Tools, and an Android emulator. From PowerShell:

```powershell
git clone https://github.com/SATananov/USGCorso.git
cd USGCorso
code .
npm ci
Copy-Item .env.example .env
```

Add the required local Supabase URL, publishable key and Android Maps API key to `.env`; do not commit real credentials. Start the emulator, then create and launch a native Development Build:

```powershell
npx expo run:android
```

Start the [Metro](https://metrobundler.dev/docs) development server in a separate terminal:

```powershell
npx expo start --dev-client
```

For a clean Metro cache, use `npx expo start --dev-client -c`. Open the Development Build on the emulator and connect it to Metro. Native module or dependency changes require a new Development Build. [Expo Go](https://expo.dev/go) does not include all native modules used by this project.

**Troubleshooting:** Confirm `adb devices -l` lists a fully booted device. If install reports `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, the installed app was signed differently; check for local data before considering removal. Maps builds require `GOOGLE_MAPS_ANDROID_API_KEY`. Supabase features need a valid `.env` and internet access.

</details>

<a id="ota-updates"></a>
<details>
<summary>OTA Updates</summary>

**Stable release:** USG Corso 1.0.1 · Android versionCode 6 · com.usgcorso.mobile · runtime 1.0.1 · ota-preview channel and branch. This is the existing Build 6; no rebuild is implied.

A visual [Expo Updates](https://docs.expo.dev/eas-update/introduction/) delivery was published 1 December 2026 on ota-preview. I increased the rollout from 10% to 100% and confirmed the new presentation on my Samsung Galaxy A13. Message: **USG Corso v1.0.1 - Welcome and Authentication Presentation**. Group ID: 18db7115-c7ff-44e1-804f-51f4bb30b169; Android update ID: 01a231cf-95b7-77a3-8c42-bf0a88c7f631. It refines Welcome/auth presentation; Google sign-in preview remains disabled.

The public APK was built from source commit 9abdad6ba8a7a90cd4da46195dd03d62929a1ec0. The December 1 OTA was exported from an isolated checkout of `b2da46a` with compatible presentation changes; it is not an export of the full main branch. The historical bundle is not exactly reproducible from the available source snapshot. The application source tested on December 1 is 8afb36b29c4a97b52404e6382574bc7d0f7c75b6 and contains later [Expo Crypto](https://docs.expo.dev/versions/latest/sdk/crypto/) integration. Build 6 does not include that later native dependency, and Google sign-in remains disabled.

The isolated Build 6 OTA candidate passed 13 Jest suites and 73 tests, distinct from current-main results and the APK build. OTA delivers compatible JavaScript/assets; native modules and permissions require a compatible build. Verify native-module availability before publication.

</details>

<a id="project-architecture"></a>
<details>
<summary>Project Architecture</summary>

### Navigation and access

```mermaid
flowchart TB
    INTRO["3D intro"] --> WELCOME["Welcome / authentication"]
    WELCOME --> GUEST["Guest access"]
    WELCOME --> LOGIN["Sign in or register"]
    WELCOME -.-> DEMO["SoftUni Demo 01–06"]
    GUEST --> MAIN["Main navigation"]
    LOGIN --> SESSION["Valid session"]
    SESSION --> MAIN
    MAIN --> TABS["9 bottom tabs"]
    MAIN --> STACK["Stack screens"]
    TABS --> AREAS["Home · My Corso · Corso Friendly<br/>Knowledge · Community · Services<br/>Events · Corso Match · About"]
    STACK --> SCREENS["Details · Materials · Care · Settings<br/>Admin screens: role required"]
```

The SoftUni Demo opens real app routes for evaluation; it does not bypass sign-in or administrator permissions.

### Android services and updates

```mermaid
flowchart TB
    SOURCE["React Native / Expo"] --> EAS["EAS Build · examOta"]
    EAS --> APK["Android APK · v1.0.1"]
    APK --> INSTALLED["Installed USG Corso"]
    SOURCE -.-> OTA["Expo Updates<br/>ota-preview · runtime 1.0.1"]
    OTA -. "compatible JS and assets" .-> INSTALLED
    INSTALLED --> BACKEND["Supabase<br/>Auth · Database · Storage · Edge Functions"]
    INSTALLED --> NATIVE["Android tools<br/>Google Maps · Location · Camera<br/>Tesseract OCR · ML Kit"]
```

The app opens with the 3D intro, then the welcome/auth gateway. Guests can browse Knowledge and see limited previews; personal features require a signed-in session. Admin stack screens additionally check the user's role. These client-side route checks do not replace backend authorization. Expo Updates deliver compatible JavaScript and assets; native changes require a new build.

</details>

<a id="softuni-requirements"></a>
<details>
<summary>SoftUni Requirements</summary>

The provided SoftUni exam specification assigns **100 points** to five technical areas. The examples below show where the implementation can be inspected; they are not a claim of a particular exam score.

| Requirement | Project evidence |
| --- | --- |
| **Navigation and structure — 20 pts** | React Navigation combines a bottom-tab navigator with a native stack. Nine tabs, detail screens and route parameters are available; see the Functional Guide. |
| **Authentication and sessions — 15 pts** | Supabase registration, login, logout, protected personal/admin routes and persistent sessions. **Guest-visible content is an intentional exception** to the specification's auth-only signed-out flow. |
| **Data and CRUD — 25 pts** | Supabase-backed lists, pull-to-refresh and create/read/edit/delete flows in My Corso and My Materials, with loading and error states. |
| **Forms and input — 20 pts** | Registration validates email, password and confirmation. My Corso uses a switch; care forms use selection and date controls. Keyboard and safe-area handling are implemented where needed. |
| **Native features — 20 pts** | Camera, image picker, device location and Google Maps produce application results. OCR and on-device translation are additional features. |

The repository includes a [published APK](#download-android-apk), source setup instructions and this **Functional Guide**, as required for submission. The Git history also contains meaningful commits across multiple days. Section **06** of the in-app SoftUni Demo is a presentation aid, not an extra graded category.

</details>

<a id="functional-guide"></a>
<details>
<summary>Functional Guide</summary>

### Application Category

Lifestyle, education and community — Cane Corso care and breed knowledge.

### Application Overview

USG Corso brings personal dog profiles, care tools, educational materials and useful places into one Android application. It offers public breed information and authenticated personal and community features. The aim is to support responsible ownership and knowledge sharing, not animal sales.

### Navigation and access

The root flow restores authentication state, displays the intro and welcome/auth gateway, then opens the main app. React Navigation composes a **Bottom Tab Navigator** and a **Native Stack Navigator**. The nine tabs are Home, My Corso, Corso Friendly, Knowledge, Community, Services, Events, Corso Match and About. The stack opens item details, materials, care tools, settings, help, legal information and administration. The app contains more than five reachable screens, including dynamic details screens.

Knowledge is public, and Community questions can be browsed publicly. Guests see limited previews of other areas. Personal records and actions require sign-in; administrative screens also check the Supabase role. Guest access is intentional product behavior and differs from a specification that requires only authentication screens while signed out.

### Authentication and sessions

Supabase Auth supports registration, sign-in/out and password recovery. Session persistence uses [AsyncStorage](https://react-native-async-storage.github.io/2.0/) with token refresh. Email-confirmation behavior depends on live Supabase configuration and is not changed by this documentation update. A cold start restores an available saved session.

### Backend and CRUD

Supabase provides authentication, database records, file storage and Edge Functions. For example, My Corso mutations save dog profiles and photos and reload the list from the backend. My Materials supports authenticated create, read, edit, delete and refresh flows. Users can submit Community questions and replies; public content may be subject to moderation. Admin tools handle supported content and professional access approvals. Available mutations depend on the section and backend policies.

List-to-detail examples include Knowledge → `KnowledgePublicDetails` (`item`), Corso Friendly → `PlaceDetails` (`placeId`), and My Materials → `MyMaterialDetails` (`item`). Server-backed lists provide refresh where implemented.

### Forms and errors

Forms cover account access, dog profiles, materials, professional applications and place proposals. Registration validates **email** (required and email-shaped), **password** (at least six characters, uppercase/lowercase letters, a number and a special character), and **confirmation** (required and identical). Material forms require a title, enforce configured text limits, and require images for image-only material types.

Beyond text fields, My Corso uses **switches** and care screens use **date and selection controls**. Safe-area and keyboard-aware layouts are used on relevant forms. Auth initialization shows loading; auth/network failures display errors; empty lists show empty-state content; refresh/save actions expose progress and success or failure feedback. Network behavior depends on connectivity and Supabase availability.

### Native device features

Corso Friendly uses Google Maps, device location, categories, place proposals, favorites and place reviews. Camera, image selection and QR detection use device features. Care History combines Supabase-backed records with local details, including health entries and some quantities. Care Calendar and reminders are stored on the device and use Android local notifications when permitted; these are not remote push notifications.

Tesseract OCR can extract Bulgarian, English and Italian text from selected or captured images. Its local OCR Test Lab is a diagnostic screen; recognition quality varies and text should be reviewed. Knowledge details can offer explicit Google ML Kit on-device translation among Bulgarian, English and Italian. Models download when needed; the current Android implementation requires Wi-Fi for that download. Machine translations are labeled and the original text remains available.

### Typical user flow

1. Open the app, complete the intro and browse public Knowledge or sign in.
2. Choose **My Corso** or **My Materials** to load records from Supabase.
3. Open an item for details; create or edit a disposable record using a validated form.
4. Refresh the list to see server data, then delete the test record where the flow permits it.

Guest access and the dedicated exam walkthrough are explained in the introductory note above.

</details>

<a id="main-features"></a>
<details>
<summary>Main Features</summary>

| Feature | What it does |
| --- | --- |
| My Corso | Manage dog profiles and photos; open a zoomable photo viewer and use supported care, diary, growth, behavior, challenge and walk screens. |
| Corso Friendly | Browse categorized places on a map or list, use device location, view details, save favorites, submit place proposals, and rate or review places. |
| Knowledge | Browse public educational materials, open details and request on-device translation when available. |
| Community | View shared Cane Corso profiles and public questions, read replies, and submit questions or replies when signed in. Moderation applies to supported content. |
| My Materials | Create, read, edit, delete and refresh the signed-in user's materials. |
| Professionals & Services | Browse public professional profiles, manage an eligible user's profile and submit an access application for admin review. Public profile fields are visibility controlled. |
| Care History & Calendar | Track care with a mix of Supabase records and local details; keep the calendar and Android reminders on the device. |
| Admin | Review supported applications, places and community content; administrator routes check the user's role. |
| Settings & languages | Manage app preferences, account, privacy, notifications, help and legal information; the interface supports Bulgarian, English and Italian. |
| Events | Informational section screen; a live events directory is not implemented. |
| Corso Match | Informational section screen; the planned lifestyle suitability feature is not implemented. |

</details>

<a id="ocr-and-translation"></a>
<details>
<summary>OCR and Translation</summary>

- The custom native Tesseract module is in `modules/usg-ocr/`; `src/ocr/ocrService.js` exposes OCR to the app. The service and OCR Test Lab apply a 25-second JavaScript timeout.
- OCR supports Bulgarian (`bul`), English (`eng`) and Italian (`ita`). Results are local and require review; the Test Lab is diagnostic, not an accuracy guarantee.
- The Android module in `modules/usg-translate/` uses Google ML Kit Translate. Knowledge details offer a manual on-device translation action for Bulgarian, English and Italian. Language models download when required; the current implementation requires Wi-Fi for downloads.
- Translation is distinct from the older experimental Supabase translation queue in migration history. That migration is not evidence of a deployed cloud translator.

</details>

<a id="technology"></a>
<details>
<summary>Technology</summary>

- **App:** [React Native](https://reactnative.dev/), [Expo SDK 58](https://docs.expo.dev/), [JavaScript](https://developer.mozilla.org/en-US/docs/Web/JavaScript), [React Navigation](https://reactnavigation.org/); [TypeScript](https://www.typescriptlang.org/docs/) tooling is available; the app is primarily JavaScript.
- **Backend:** [Supabase](https://supabase.com/docs) Auth, Database, Storage and Edge Functions, backed by [PostgreSQL](https://www.postgresql.org/docs/); [AsyncStorage](https://react-native-async-storage.github.io/2.0/) persists sessions.
- **Android and device APIs:** [Expo Camera](https://docs.expo.dev/versions/latest/sdk/camera/), [Expo ImagePicker](https://docs.expo.dev/versions/latest/sdk/imagepicker/), [Expo Location](https://docs.expo.dev/versions/latest/sdk/location/), [Expo Notifications](https://docs.expo.dev/versions/latest/sdk/notifications/) and [Expo Updates](https://docs.expo.dev/eas-update/introduction/); [React Native Maps](https://github.com/react-native-maps/react-native-maps), [Google Maps Platform](https://developers.google.com/maps/documentation/android-sdk), [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) and [Google ML Kit](https://developers.google.com/ml-kit/language/translation).
- **Build and graphics:** [EAS Build](https://docs.expo.dev/build/introduction/), [EAS Update](https://docs.expo.dev/eas-update/introduction/), [Expo Dev Client](https://docs.expo.dev/develop/development-builds/introduction/), [Expo GL](https://docs.expo.dev/versions/latest/sdk/gl-view/) and [Three.js](https://threejs.org/docs/).

</details>

<a id="automated-tests"></a>
<details>
<summary>Automated Tests</summary>

The latest verified current-main local run (1 December 2026, HEAD 8afb36b29c4a97b52404e6382574bc7d0f7c75b6) reported **24/24 Jest suites and 186/186 tests passing** in 16.976 seconds; npx --no-install tsc --noEmit passed. A non-failing React act warning remains in KnowledgePublicList.js. This is local evidence, not GitHub CI or live backend verification. The earlier failed run inherited production environment settings; after restoring NODE_ENV=test and clearing OTA profile settings, all 186 tests passed. The runner is configured in jest.config.js and package.json.

| Test area | What the source tests exercise |
| --- | --- |
| Authentication | Login/registration validation, session initialization, sign-in/out events and authentication-state races. |
| Navigation and access | Protected personal screens, guest sign-in gate and administrator-role restrictions. |
| My Materials and data flows | Create/read/update/delete service calls (mocked), form limits, list/detail navigation, refresh, loading/error and retry states. |
| Places | Request success/failure, stale-response handling and place submission outcomes. |
| Mobile/OCR | Picker options, permission denial, crop cancellation and OCR invocation boundaries using mocks. |
| SoftUni Demo | Six demonstration groups, accordion controls and routing to real app/authentication flows. |

Run from the repository root with [Node.js](https://nodejs.org/) and [npm](https://docs.npmjs.com/) installed:

```powershell
npm ci
$env:NODE_ENV = "test"
Remove-Item Env:EAS_BUILD_PROFILE -ErrorAction SilentlyContinue
Remove-Item Env:EXPO_NO_DOTENV -ErrorAction SilentlyContinue
npm test -- --roots tests --testMatch '**/*.test.js' --no-cache
npx --no-install tsc --noEmit
```

`npm test` uses [**Jest**](https://jestjs.io/docs/getting-started) / jest-expo with in-band execution. The full suite description is in [`tests/README.md`](tests/README.md). Separate Python checks under `tests/arena/` are **not** part of the Jest command.

**Test scope:** the Jest cases mock Supabase calls, authentication events and relevant native operations. They verify application logic and UI handling, not a live Supabase environment, physical Android permissions, actual OCR accuracy or a full APK acceptance test. For device evidence, see [Verified on device](#development-status).

</details>

<a id="git-branches-and-releases"></a>
<details>
<summary>Git Branches and Releases</summary>

The repository uses one main development line and separate branches for OTA and exam-release preparation. Branches are source-control workstreams; they are not separate Android apps.

| Branch | Purpose |
| --- | --- |
| [`main`](https://github.com/SATananov/USGCorso/tree/main) | Current application source and up-to-date SoftUni documentation. |
| [`feature/eas-ota`](https://github.com/SATananov/USGCorso/tree/feature/eas-ota) | Separate work on EAS/OTA updates and Android preview verification. |
| [`feature/exam-ota-101`](https://github.com/SATananov/USGCorso/tree/feature/exam-ota-101) | Preparation and documentation of the SoftUni v1.0.1 OTA-enabled release. |

| Git tag | Release |
| --- | --- |
| [`softuni-v1.0.0`](https://github.com/SATananov/USGCorso/releases/tag/softuni-v1.0.0) | Earlier exam-preparation release, retained as a versioned checkpoint. |
| [`softuni-v1.0.1`](https://github.com/SATananov/USGCorso/releases/tag/softuni-v1.0.1) | **Published exam release** with the recommended standalone Android APK, `USGCorso_1.0.1_SoftUni.apk`. |

**Source and release distinction:** the v1.0.1 APK was built from application source commit [`9abdad6`](https://github.com/SATananov/USGCorso/commit/9abdad6ba8a7a90cd4da46195dd03d62929a1ec0). The `softuni-v1.0.1` Git tag points to the subsequent release-documentation commit [`805d204`](https://github.com/SATananov/USGCorso/commit/805d20454d32cace9d9e59f1d971868adf03a9c4). Later README and Roadmap commits do not change the published APK.

**OTA is different from Git:** `ota-preview` is an **Expo Updates channel** mapped to an EAS update branch also named `ota-preview`. Neither is a Git branch or tag. The exam APK was built with the `examOta` EAS profile and uses runtime `1.0.1` for compatible JavaScript/asset updates. Native changes still require a new Android build. See [OTA Updates](#ota-updates) and [Download Android APK](#download-android-apk).

</details>

<a id="development-status"></a>
<details>
<summary>Development Status</summary>

The status below distinguishes features present in source code from what has been checked on the signed Android exam build.

### Implemented

Authentication and session persistence, the nine-tab app, Supabase-backed personal and community flows, place favorites and reviews, professional profiles and access applications, admin moderation, dog care records with local notifications, OCR and on-device translation are implemented in the source. Events and Corso Match currently show informational content only.

### Verified on device

The signed v1.0.1 APK signature, version, JavaScript bundle and OCR models were checked. On a Samsung Galaxy A13, standalone launch without Metro, navigation, sign-in, Google Maps and Knowledge were checked. OTA delivery and restoration of the clean Home screen were also confirmed on that device on 27 November 2026. On 1 December 2026, I also confirmed the new Welcome and authentication presentation on the Samsung after OTA delivery. These checks do not cover every feature or a full acceptance pass. The published release and APK checksums are documented above.

### Still in development

Planned or incomplete work includes a live Events directory, full Corso Match logic, broader community interaction and services coverage, deeper backend privacy controls, broader editorial review and translation coverage, and integration with the wider USG platform. OCR accuracy can vary on complex documents. Local care notifications are not a remote push notification system. [Google Play](https://play.google.com/console/about/) publication has not occurred. See [ROADMAP.md](ROADMAP.md) for future directions; planned features are not part of the published exam APK.

</details>

<a id="about-us"></a>
<details>
<summary>About USG</summary>

**USG — Unico Suo Genere™** is a cultural and educational Cane Corso project built around knowledge, history, responsibility and respect for the breed. USGCorso is not a dog-selling marketplace.

</details>

<a id="links"></a>
<details>
<summary>Links</summary>

- [USGCorso repository](https://github.com/SATananov/USGCorso)
- [Official SoftUni exam APK](https://github.com/SATananov/USGCorso/releases/tag/softuni-v1.0.1)
- [USG Cane Corso Platform](https://usg-cane-corso-platform.com/)
- [Examiner Guide](EXAMINER_GUIDE.md)
- [Project Roadmap](ROADMAP.md)
- [Automated Test Guide](tests/README.md)

</details>

<a id="author"></a>
<details>
<summary>Author</summary>

**Stefan Tananov**

SoftUni username: `tanashi`

**USG — Unico Suo Genere™**

© 2026 Stefan Tananov · USG. The repository also contains third-party software and license notices; see [LICENSE](LICENSE).

</details>
