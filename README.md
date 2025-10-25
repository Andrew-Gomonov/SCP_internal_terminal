# SCP Viewer (Windows 7 Style)

Веб-приложение, которое имитирует рабочий стол Windows 7 и открывает статьи scpfoundation.net через безопасный бэкенд-прокси.

## Функции

- Проводник Windows 7 с виртуальной файловой системой в памяти: дерево каталогов, хлебные крошки, кнопки навигации назад/вперёд/вверх, поиск по поддереву с подсветкой совпадений и переключение режимов отображения (значки/таблица).
- Контекстное меню элементов (открыть, переименовать, удалить, свойства) и модальный предпросмотр изображений и документов, синхронизированный со статус-баром.
- Интеграция с Блокнотом: текстовые файлы из проводника открываются в режиме ``read-only`` через событие шины.
- SCP Viewer с загрузкой статей через прокси и скачиванием в формате ``.txt``.

## Установка

```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .\.venv\Scripts\activate
pip install -r requirements.txt
playwright install chromium
```

## Запуск

```bash
python backend/app.py
# или
FLASK_APP=backend/app.py flask run
```

Приложение доступно на http://127.0.0.1:5000.

## Тесты

- API: `pytest tests/test_api.py -q`
- Визуальные (Playwright): `pytest tests/test_ui_play.py -q`
- Юнит-тесты файловой системы: `node --test frontend/src/core/filesystem/__tests__/fileSystemUtils.test.mjs frontend/src/core/filesystem/__tests__/fileSystemService.test.mjs`

## Лицензия контента

Статьи SCP распространяются по лицензии [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). При перепубликации обязательно указывайте атрибуцию и ссылку на оригинал.
