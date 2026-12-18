# Smart Home Sensor API

Для запуска нужен Docker с командой `docker compose`.

Из папки `apps`:

```bash
./init.sh
```

Скрипт собирает образы, запускает монолит, temperature-api, два микросервиса и три PostgreSQL, затем ждёт готовности всех семи контейнеров. Та же команда вручную:

```bash
docker compose up --build --wait --wait-timeout 120
```

Монолит доступен на http://localhost:8080, эмулятор температуры — на http://localhost:8081. Внутри Docker монолит обращается к сервисам по именам `postgres` и `temperature-api`.

## Проверка задания 5

Импортируйте `smarthome-api.postman_collection.json` в Postman. Выполните **Create Sensor**, затем несколько раз **Get All Sensors**: у температурного датчика должны меняться `value` и `last_updated`, статус — `active`.

Тот же сценарий через терминал:

```bash
curl -X POST http://localhost:8080/api/v1/sensors \
  -H 'Content-Type: application/json' \
  -d '{"name":"Living Room Temperature","type":"temperature","location":"Living Room","unit":"°C"}'

curl http://localhost:8080/api/v1/sensors
curl http://localhost:8080/api/v1/sensors
```

При создании датчика сохраняются его данные и начальное значение `0`. Актуальная температура подставляется при GET-запросе: в режиме MVP — через Telemetry Service, в режиме задания 5 — напрямую из temperature-api.

Эмулятор можно проверить напрямую:

```bash
curl 'http://localhost:8081/temperature?location=Living%20Room'
curl http://localhost:8081/temperature/1
```

Поддерживаются `GET /temperature?location=...`, `GET /temperature?sensorId=...`, `GET /temperature/{sensorId}` и `GET /health`. Комнаты: `1` — `Living Room`, `2` — `Bedroom`, `3` — `Kitchen`. Для неизвестного ID комната — `Unknown`, для неизвестной комнаты ID — `0`.

Ответ соответствует структуре `TemperatureResponse` монолита: `value`, `unit`, `timestamp`, `location`, `status`, `sensor_id`, `sensor_type`, `description`. Температура случайная, от 15 до 30 °C; два соседних опроса одного датчика возвращают разные значения.

## Управление запуском

```bash
docker compose ps
docker compose logs -f
docker compose down
```

Данные PostgreSQL сохраняются в томе `postgres_data` после остановки контейнеров. `smart_home/init.sql` выполняется при первом запуске с пустым томом. Базу `smarthome` создаёт образ PostgreSQL через `POSTGRES_DB`, скрипт создаёт таблицу и индексы.

## Запуск temperature-api без Docker

Нужен Node.js 22 или новее. Из папки `apps/temperature-api`:

```bash
npm start
npm test
```

Сторонних npm-зависимостей нет; `npm install` не требуется. Порт по умолчанию — 8081, его можно изменить переменной `PORT`.

## Задание 6: MVP

По умолчанию Compose запускает режим MVP. Внешний API монолита остаётся на `8080`; Device Service доступен на `localhost:8082`, Telemetry Service и его Swagger UI — на `localhost:8083/docs`.

```mermaid
flowchart LR
    Client[Postman] --> Monolith[Монолит: Go]
    Monolith --> Devices[Устройства: JavaScript]
    Monolith --> Telemetry[Телеметрия: Python]
    Devices --> DevicesDB[(devices)]
    Telemetry --> TelemetryDB[(telemetry)]
    Telemetry --> Devices
    Telemetry --> Emulator[Эмулятор температуры]
```

В Device Service используются классы `DeviceRepository` и `DeviceService`; в Telemetry Service — `MeasurementRepository`, `DeviceDirectory`, `TemperatureClient` и `TelemetryService`. Сервисы не читают таблицы друг друга. Доступ к старой БД нужен только для однократного переноса метаданных при первом старте Device Service.

Перенос сохраняет ID и не меняет старые записи. Маркер в `devices.migrations` не даёт повторить импорт при перезапуске. Устройства удаляются логически: `registration_status=DISABLED`; история остаётся в базе телеметрии. Новые устройства и показания не записываются обратно в БД монолита.

Для проверки сначала создайте датчик через **Create Sensor** и используйте полученный `id` вместо `ID` в примерах:

```bash
curl http://localhost:8080/api/v1/sensors/ID
curl http://localhost:8080/api/v1/telemetry/sensors/ID/latest
curl 'http://localhost:8080/api/v1/telemetry/sensors/ID/measurements?limit=10'

curl -X PATCH http://localhost:8080/api/v1/sensors/ID/value \
  -H 'Content-Type: application/json' -d '{"value":0,"status":"active"}'
```

`GET /api/v1/sensors` и `GET /api/v1/sensors/{id}` опрашивают эмулятор через Telemetry Service и сохраняют измерение. `latest` и `measurements` читают только базу. Если источник температуры недоступен, возвращается прежнее измерение со статусом `stale` и исходным временем; при отсутствии измерений — `503`. Недоступность сервиса устройств не обходится возвратом старых данных из другой базы.

Список истории отсортирован от новых записей к старым, `limit` — от 1 до 500. При чтении по названию комнаты должен существовать зарегистрированный датчик в этой комнате.

### Проверки

При запущенном Compose из папки `apps`:

```bash
node test-mvp.mjs
```

Скрипт создаёт собственный датчик, проверяет CRUD, сохранение истории, чтение без нового опроса, запись нуля, валидацию и отключение. После проверки датчик отключается.

Тесты логики устройств: `cd device-service` и `npm test`. Тесты Python — `python -m unittest -v` из `telemetry-service` после установки его зависимостей. Тесты Go выполняются при сборке образа монолита.

### Режим задания 5

Чтобы направить монолит обратно в его старую БД и напрямую в temperature-api:

```bash
DEVICE_SERVICE_URL= TELEMETRY_SERVICE_URL= docker compose up -d --wait app
```

Это переключение хранилища, а не обратная миграция: записи, созданные в MVP, в старой БД не появятся. Для возврата к MVP:

```bash
docker compose up -d --wait app
```

Контракты в задании 4 описывают целевую систему с домами, UUID и авторизацией. Текущий MVP использует переходные контракты: `api/mvp.devices.openapi.json`, `api/mvp.telemetry.openapi.json`. API здесь предназначен для локального учебного запуска.
