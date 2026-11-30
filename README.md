# PocketJava — Веб-эмулятор Java-игр (J2ME)

PWA-приложение на React + TypeScript для запуска классических `.jar` (MIDP 2.0 / CLDC 1.1) игр в браузере с аутентичными RMS-сохранениями, поддержкой геймпадов, сенсорной клавиатурой (`web-haptics`) и режимом «телефон как беспроводной пульт».

## Быстрый старт

```bash
# Установка зависимостей
npm install

# Запуск веб-приложения (доступно в локальной сети по Wi-Fi)
npm run dev

# (Опционально) Запуск локального WebRTC signaling-сервера для режима «Телефон-пульт»
npm run signaling
```

## Подключение ядра FreeJ2ME для любых `.jar` игр

1. Поместите AWT-сборку `freej2me.jar` в:
   `apps/web/public/emulators/freej2me/freej2me.jar`
2. Перезагрузите страницу — PocketJava автоматически обнаружит ядро и включит **FreeJ2ME (CheerpJ WASM)**.
3. Без `freej2me.jar` можно сразу протестировать всё управление, тактильный отклик и RMS-сохранения на встроенном **Demo Sandbox MIDlet («Кирпичи 2005»)**.

## Проверка сборки и тестов

```bash
npm run typecheck
npm run test
npm run build
```
