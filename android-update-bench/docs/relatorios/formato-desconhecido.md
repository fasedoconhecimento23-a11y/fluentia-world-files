# Relatorio da bancada de atualizacao Android

- Gerado em: 2026-12-22T04:34:00.461Z
- Cenario: unknown-format
- Ambiente: simulador-local
- Dispositivo: simulator-local (simulador-local, Android 14)
- Pacote: com.fluentia.world.bench
- Instalacao por cima: **NAO_EXECUTADA**
- Resultado: **passou**
- Motivo: Formato desconhecido bloqueado sem alterar o ficheiro.
- Dados preservados: sim
- Simulado (adb falso): sim

## APKs

| | Pacote | versionCode | versionName | Depuravel | Certificado SHA-256 |
| --- | --- | --- | --- | --- | --- |
| A | com.fluentia.world.bench | 1 | 1.0-bench-A | sim | 5137d242817f30ec... |
| B | com.fluentia.world.bench | 2 | 2.0-bench-B | sim | 5137d242817f30ec... |

## Passos

- [x] Procurar adb — tests/helpers/fake-adb.js
- [x] Classificar dispositivo — simulador-local (simulator-local, Simulador local)
- [x] Ler APKs — A=com.fluentia.world.bench v1; B=com.fluentia.world.bench v2
- [x] Confirmar builds de teste — android:debuggable=true nas duas APKs
- [x] Instalar versao A — adb install -r app-a.apk
- [x] Semear dados de prova — fixture unknown-format-v99; schemaVersion=99; hash=05aaa5f8b176...
- [x] Ler estado antes — schemaVersion=99
- [x] Instalar versao B por cima — adb install -r app-b.apk (sem desinstalar)
- [x] Confirmar versao B instalada — versionCode=2
- [x] Abrir versao B — com.fluentia.world.bench/com.fluentia.bench.MainActivity
- [x] Formato desconhecido — schemaVersion=99 e ficheiro intacto

## Avisos

- Ensaio local com adb simulado: nao houve instalacao Android real. A instalacao por cima fica marcada como NAO EXECUTADA.

