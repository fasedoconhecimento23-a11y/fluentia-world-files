# Relatorio da bancada de atualizacao Android

- Gerado em: 2026-12-22T04:34:03.674Z
- Cenario: success
- Ambiente: simulador-local
- Dispositivo: simulator-local (simulador-local, Android 14)
- Pacote: com.fluentia.world.bench
- Instalacao por cima: **rejeitada**
- Resultado: **rejeitada**
- Motivo: A APK B tem o pacote "com.fluentia.world.bench.outro", diferente do pacote da APK A ("com.fluentia.world.bench"). O Android instalaria outra app, nao faria atualizacao por cima. Nada foi instalado.
- Tipo de rejeicao: pacote
- Dados preservados: sim
- Simulado (adb falso): sim

## APKs

| | Pacote | versionCode | versionName | Depuravel | Certificado SHA-256 |
| --- | --- | --- | --- | --- | --- |
| A | com.fluentia.world.bench | 1 | 1.0-bench-A | sim | 5137d242817f30ec... |
| B | com.fluentia.world.bench.outro | 2 | 2.0-bench-B | sim | 5137d242817f30ec... |

## Passos

- [x] Procurar adb — tests/helpers/fake-adb.js
- [x] Classificar dispositivo — simulador-local (simulator-local, Simulador local)
- [x] Ler APKs — A=com.fluentia.world.bench v1; B=com.fluentia.world.bench.outro v2
- [x] Confirmar builds de teste — android:debuggable=true nas duas APKs
- [x] Instalar versao A — adb install -r app-a.apk
- [x] Semear dados de prova — fixture seed-v1; schemaVersion=1; hash=ffca1f5c0d08...
- [x] Ler estado antes — schemaVersion=1
- [ ] Pre-verificar atualizacao — A APK B tem o pacote "com.fluentia.world.bench.outro", diferente do pacote da APK A ("com.fluentia.world.bench"). O Android instalaria outra app, nao faria atualizacao por cima. Nada foi instalado.
- [x] Confirmar dados apos rejeicao — estado da versao A igual ao estado antes

