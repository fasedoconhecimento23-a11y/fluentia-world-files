# Relatorio da bancada de atualizacao Android

- Gerado em: 2026-12-22T04:33:58.141Z
- Cenario: after-write-interruption
- Ambiente: simulador-local
- Dispositivo: simulator-local (simulador-local, Android 14)
- Pacote: com.fluentia.world.bench
- Instalacao por cima: **NAO_EXECUTADA**
- Resultado: **passou**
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
- [x] Semear dados de prova — fixture seed-v1; schemaVersion=1; hash=ffca1f5c0d08...
- [x] Ler estado antes — schemaVersion=1
- [x] Instalar versao B por cima — adb install -r app-b.apk (sem desinstalar)
- [x] Confirmar versao B instalada — versionCode=2
- [x] Configurar interrupcao depois de guardar — BENCH_FAULT after-write
- [x] Abrir versao B — com.fluentia.world.bench/com.fluentia.bench.MainActivity
- [x] Migrar para formato novo — schemaVersion=2
- [x] Comparar progresso, favoritos, sessao e voz — todos os dados de negocio iguais
- [x] Interromper depois de guardar — v2 gravado com migration.count=1; processo interrompido antes de confirmar
- [x] Reabrir sem migrar duas vezes — ficheiro igual (migration.count=1); sem nova escrita

## Comparacao antes/depois

- Iguais: sim

## Idempotencia

- Migracao aplicada 1 vez(es); count no ficheiro: 1
- Reabrir sem escrever: sim
- Hash depois de reabrir: igual

## Avisos

- Ensaio local com adb simulado: nao houve instalacao Android real. A instalacao por cima fica marcada como NAO EXECUTADA.

