# المبايعة

لعبة محلية لثلاثة لاعبين لا تحتاج إلى اتصال بالإنترنت. تبقى الخانات التسع
ثابتة على ١٠ حبات لكل خانة، بإجمالي ٩٠ حبة.

## إنشاء APK من GitHub

كل رفع إلى GitHub يشغّل **Build Android APK** (Capacitor). نزّل
`almubayaa-apk` من **Artifacts** ثم ثبّت `app-debug.apk`.

محليًا: `pnpm run build:web` ثم `pnpm exec cap sync android`.
