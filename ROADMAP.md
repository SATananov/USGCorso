# USGCorso — Future Roadmap

**USG — Unico Suo Genere™**

**Project:** USGCorso / USG Corso Companion

This document outlines possible next steps for the ongoing USGCorso project. **Planned features are not presented as implemented or as part of the SoftUni v1.0.1 exam APK.** Scope, order, design and release decisions may change after testing and review.

[Back to README](README.md#jump-to) · [Current development status](README.md#development-status) · [Automated tests](README.md#automated-tests)

---

## Current foundation

The published exam version demonstrates real app navigation, [Supabase](https://supabase.com/docs) authentication and personal content, community and Knowledge flows, place discovery, [Google Maps Platform](https://developers.google.com/maps/documentation/android-sdk), camera/image selection, Android notifications, [Tesseract OCR](https://github.com/tesseract-ocr/tesseract) and [Google ML Kit](https://developers.google.com/ml-kit/language/translation) on-device translation. The source also contains administration and professional-service functionality. **Implementation does not mean that every feature has been validated on every Android device.** For verified-device evidence and limitations, refer to the [README](README.md#development-status) and [Examiner Guide](EXAMINER_GUIDE.md). Technology context: [React Native](https://reactnative.dev/) and [JavaScript](https://developer.mozilla.org/en-US/docs/Web/JavaScript), with [Expo](https://expo.dev/) and [React Navigation](https://reactnavigation.org/); [Supabase](https://supabase.com/docs) uses [PostgreSQL](https://www.postgresql.org/docs/). The 3D intro uses [Three.js](https://threejs.org/docs/). [TypeScript](https://www.typescriptlang.org/docs/) tooling is available.

## Planned development

### 1. Quality, reliability and privacy

- Complete device-based acceptance checks for registration, session restoration, CRUD, permissions, camera, location and error states.
- Expand automated coverage around critical forms, navigation, offline/error recovery and account boundaries.
- Continue security reviews of Supabase authorization, data visibility, moderation permissions and account privacy before production changes.
- Improve accessibility, screen responsiveness and the consistency of Bulgarian, English and Italian interface text.

### 2. Knowledge and cultural heritage

- Broaden editorially reviewed educational content, including breed history, responsible care and functional characteristics of the Cane Corso.
- Improve provenance, editorial review and translations across Bulgarian, English and Italian.
- Refine OCR quality and review workflows; machine recognition and translation should remain clearly distinguishable from verified source material.
- Connect relevant educational content with the wider [USG Cane Corso Platform](https://usg-cane-corso-platform.com/) without losing editorial independence.

### 3. Community and responsible participation

- Develop additional community interactions and trustworthy reporting/moderation flows.
- Keep public contributions relevant to Cane Corso, with appropriate review of photos and descriptions.
- Strengthen member-level privacy and transparency around what is public or personal.

### 4. Places, professionals and practical services

- Expand relevant, reviewable categories such as veterinary care, pet shops, dog-friendly places and services for large breeds.
- Explore a dedicated **Transport** category for people and providers transporting Cane Corso and other large dogs.
- Improve geographic discovery, user-submitted updates, place verification and service-profile quality.

### 5. Events and Corso Match

- Turn the **Events** informational screen into a useful, maintained events directory with meaningful details and discovery tools.
- Develop **Corso Match** beyond its informational starting point, focusing on responsible education about whether a Cane Corso fits a person's experience, expectations and lifestyle.

### 6. Wider platform and distribution

- Continue aligning the mobile experience with the USG cultural and educational platform.
- Evaluate a future Google Play release only after native-build verification, privacy review, release preparation and adequate user testing.
- Keep [Expo](https://expo.dev/)/[EAS Build](https://docs.expo.dev/build/introduction/) delivery and compatible [EAS Update](https://docs.expo.dev/eas-update/introduction/) updates separate from changes that require a new native Android build.


### 7. Account, backend and release foundations

**Disabled experiment:** Google Authentication is present in source but disabled. Consider enabling it only after native crypto/runtime validation, safe existing-account migration, identity collision handling, recovery and secure account linking are tested. Do not treat it as available in Build 6.

**Authentication proposals:**
- Evaluate email ownership verification only after reviewing live Supabase settings and existing-account impact.
- Plan an existing-account migration, account recovery, identity linking and account lifecycle handling.
- Protect administrative accounts with least privilege and arrange private examiner access. Revoke or rotate any credentials previously exposed in public documentation.

**Backend and privacy proposals:**
- Verify live Supabase Row Level Security, grants, RPC permissions and Storage policies before describing them as deployed.
- Review staged authorization SQL in disposable/staging environments; staged review scripts are not production controls.
- Add privacy/data controls for profile visibility, photos, location, user content and account export/correction/deletion, with appropriate GDPR/legal review.

**Application quality proposals:**
- Expand automated coverage using [Jest](https://jestjs.io/docs/getting-started), while separately testing real devices and live-backend behavior.
- Improve accessibility, performance, font scaling, keyboard handling and BG/EN/IT localization.
- Improve OCR and translation workflows; label machine output and retain reviewed source content.

**Distribution proposals:**
- Keep stable and candidate [EAS Update](https://docs.expo.dev/eas-update/introduction/) branches/runtimes isolated and verify native-module availability before publication.
- Document Android signing ownership, keystore recovery, app identity/versioning and release provenance before distribution changes.
- Use controlled rollouts and a rollback plan; preserve Build 6.
- Evaluate Google Play only after policy, privacy, production-environment and acceptance reviews. No approval or date is promised.
- Consider future iOS only after platform-specific native capability and testing are planned.

## Guiding principles

USGCorso is intended to inform, connect and support responsible engagement with the Cane Corso breed. **It is not a marketplace for selling dogs, a replacement for kennel organizations or a substitute for professional veterinary advice.** Contributions, public profiles and community features should respect privacy and responsible moderation.

## What this document does not claim

- No completion dates or release promises are established here.
- The SoftUni exam APK does not contain completed implementations of every item above.
- A planned feature is not automatically a production-ready, tested or approved service.

---

[Back to README](README.md#jump-to) · [Examiner Guide](EXAMINER_GUIDE.md) · [Automated test guide](tests/README.md)
