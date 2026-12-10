# واصل ليمَك — ملاحظات للنشر

## كل نشر لـ public/index.html أو public/sw.js
1. ارفع الرقم بـ `public/sw.js`: `const VER = 'leemak-vNNN'` (الرقم اللي على origin/main + 1).
2. **نفس الرقم** بـ `public/index.html` بمكانين: `var VER='vNNN'` (تبليغ الأخطاء + حارس الشاشة الفارغة).
   إذا ما تطابق، التلفونات ترفض ملف الفرق الصغير وتنزّل الصفحة كاملة (~650KB) بكل تحديث — هذا اللي صار من v616 لـ v659.
3. شغّل `node tools/mkpatch.mjs` (آخر خطوة قبل الـ commit) وضيف `public/u/` للـ commit.
4. افحص السكربتات بـ `node --check`، وبعدين commit و `git -c push.negotiate=true push origin main`.

## إشعارات تطبيق الأندرويد الجديد (نسختنا — ريبو wasel-leemak-ios/android-app)
- رموز FCM بالـKV تحت `uf:` (مو `u:` حتى leemak-api ما يدزها لـ Expo). worker/app.js يدزها مباشرة لـ FCM.
- مفتاح Firebase (service account) بـ D1 «leemak-sec» (binding SEC) — مو بالريبو لأنه عام. إذا تبدّل المفتاح: حدّث الصف fcm_sa.
