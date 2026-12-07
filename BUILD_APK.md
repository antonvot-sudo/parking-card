# Сборка APK

Приложение — веб-проект (React + Vite). Для упаковки в APK используется Capacitor.

## Вариант 1. GitHub Actions (ничего ставить не нужно)
1. Загрузите проект в репозиторий GitHub.
2. Вкладка **Actions** → **Build Android APK** → **Run workflow**.
3. Скачайте `app-debug.apk` из **Artifacts**, перенесите на телефон и установите.

## Вариант 2. Локально (нужны Node 20, JDK 21, Android SDK)
```bash
npm install
npm run build
npm i --no-save @capacitor/core @capacitor/cli @capacitor/android @capacitor/filesystem @capacitor/share
mkdir www && cp dist/index.html www/index.html
npx cap init "Парковочные карточки" ru.parkingcard.app --web-dir=www
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

## Вариант 3. Без APK
Откройте страницу в Chrome на Android → ⋮ → «Установить приложение» / «Добавить на главный экран».
