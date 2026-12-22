# Relatorio da bancada de atualizacao Android

- Gerado em: 2026-12-22T04:34:04.842Z
- Cenario: success
- Ambiente: simulador-local
- Dispositivo: simulator-local (simulador-local, Android 14)
- Pacote: com.fluentia.world.bench
- Instalacao por cima: **rejeitada**
- Resultado: **rejeitada**
- Motivo: A APK B tem versionCode 1, que nao e maior do que o versionCode 1 da APK A. A atualizacao precisa de versao crescente. Nada foi instalado.
- Tipo de rejeicao: versao
- Dados preservados: sim
- Simulado (adb falso): sim

## APKs

| | Pacote | versionCode | versionName | Depuravel | Certificado SHA-256 |
| --- | --- | --- | --- | --- | --- |
| A | com.fluentia.world.bench | 1 | 1.0-bench-A | sim | 5137d242817f30ec... |
| B | com.fluentia.world.bench | 1 | 1.0-bench-B | sim | 5137d242817f30ec... |

## Passos

- [x] Procurar adb — tests/helpers/fake-adb.js
- [x] Classificar dispositivo — simulador-local (simulator-local, Simulador local)
- [x] Ler APKs — A=com.fluentia.world.bench v1; B=com.fluentia.world.bench v1
- [x] Confirmar builds de teste — android:debuggable=true nas duas APKs
- [x] Instalar versao A — adb install -r app-a.apk
- [x] Semear dados de prova — fixture seed-v1; schemaVersion=1; hash=ffca1f5c0d08...
- [x] Ler estado antes — schemaVersion=1
- [ ] Pre-verificar atualizacao — A APK B tem versionCode 1, que nao e maior do que o versionCode 1 da APK A. A atualizacao precisa de versao crescente. Nada foi instalado.
- [x] Confirmar dados apos rejeicao — estado da versao A igual ao estado antes

