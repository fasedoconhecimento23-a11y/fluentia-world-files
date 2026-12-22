# FLUENTIA WORLD — Bancada de testes de atualização Android sem perda de progresso

Bancada local para verificar uma atualização real do Android: instalar a versão A, criar progresso,
instalar a versão B por cima **sem desinstalar** e comprovar que o progresso continua. Inclui uma
app de demonstração com WebView (versões A e B), dados de prova, migração v1 → v2, um ponto de teste
só para builds de teste, um script local que aceita as duas APKs e testes automáticos em Node.js.

## Estado nesta entrega

| Item | Estado |
| --- | --- |
| Lógica de formatos, migração e comparação (JavaScript, `bench-core/`) | Implementada e testada |
| Script local `tools/update-bench.js` | Implementado e testado com adb simulado |
| Projeto Android (versões A e B, WebView, receiver de teste) | Implementado; **não compilado** neste ambiente |
| APKs A e B | **Não geradas** neste ambiente (sem Java, Gradle, Android SDK) |
| Instalação por cima em Android real | **NÃO EXECUTADA** |
| Testes automáticos `node --test` | **30 testes, 30 passaram, 0 falharam** |
| Relatórios de exemplo em `docs/relatorios/` | Gerados com **adb simulado** (`simulado: true`, `instalacaoPorCima: "NAO_EXECUTADA"`) |

Este ambiente não tem `java`, `javac`, `gradle`, `adb`, `sdkmanager`, `aapt2`, `apksigner` nem
emulador Android. Por isso a compilação das APKs e a instalação por cima num dispositivo real ficaram
**não executadas**. O procedimento está pronto e os testes automáticos cobrem a lógica e o script.
Não foi usado código privado do Fluentia, chave de assinatura real, GitHub Actions nem repositórios
privados. Todos os dados e chaves são de teste.

## Estrutura

```
android-update-bench/
├── README.md
├── package.json
├── bench-core/                  logica partilhada (JavaScript ESM, sem dependencias)
│   ├── format.js                formatos v1/v2, validacao e inspecao sem escrita
│   ├── migrate.js               migracao v1 -> v2, ensureMigrated, openState
│   ├── compare.js               comparacao semantica antes/depois e invariantes
│   ├── storage.js               backends em memoria e com falha simulada
│   └── index.js
├── fixtures/
│   ├── seed-v1.json             dados de prova: 4 niveis, favoritos, sessao suspensa, voz
│   ├── unknown-format-v99.json  formato desconhecido (nunca pode ser apagado)
│   └── corrupt.json             JSON invalido
├── app/                         projeto Android (Gradle, Java, WebView)
│   ├── build.gradle.kts
│   └── src/
│       ├── main/                app comum: MainActivity, BenchStore, assets/www, assets/bench
│       ├── a/                   flavor A: formato 1, versionCode 1 (assets/bench/version.json)
│       ├── b/                   flavor B: formato 2, versionCode 2 (assets/bench/version.json)
│       └── debug/               PONTO DE TESTE: BenchControlReceiver + acoes BENCH_*
├── tools/
│   ├── update-bench.js          script local (adb, pre-verificacao, instalacao -r, comparacao)
│   ├── build-demo-assets.js     copia bench-core/fixtures para os assets da app
│   ├── make-examples.js         gera os relatorios de exemplo com adb simulado
│   └── make-test-keystore.sh    gera a chave PKCS12 de teste com keytool
├── tests/
│   ├── migration.spec.js        11 testes do nucleo
│   ├── bench-script.spec.js     16 testes do script com adb simulado
│   ├── project.spec.js          3 testes estruturais (assets, debug, flavors)
│   └── helpers/                 fake-adb, fake-aapt2, fake-apksigner
├── docs/relatorios/             relatorios JSON e Markdown dos cenarios
└── demo-web/                    demonstracao offline no browser da mesma logica (sem Android)
```

## Testes automáticos

Requisito: Node.js 20 ou mais recente (executado em Node v24.22.1). Não há dependências nem `npm install`.

```bash
cd android-update-bench
npm test                        # ou: node --test tests/*.spec.js
```

Resultado desta entrega: **30 testes, 30 passaram, 0 falharam**.

Cobrem:

- formatos v1, v2, vazio, corrompido e desconhecido;
- migração v1 → v2 com progresso por nível, favoritos, sessão suspensa com resposta por enviar
  (`pendingAnswer`) e preferências de voz (`language` → `locale`), incluindo campos extra;
- recusa de v1 inválido sem produzir v2;
- idempotência: abrir v1 com B grava uma vez; reabrir v2 não volta a gravar;
- **falha antes de guardar**: v1 fica intacto e a abertura seguinte migra uma vez;
- **falha depois de guardar**: v2 fica gravado e reabrir não migra outra vez;
- **formato desconhecido e JSON inválido**: bloqueados, sem escrita e sem alterar o ficheiro;
- comparação antes/depois: aceita v1 → v2 igual e deteta níveis, favoritos, sessão ou voz alterados;
- script local com adb simulado: sucesso em emulador, sucesso em aparelho físico, simulador local,
  falha de migração recuperável, interrupção depois de guardar, formato desconhecido, rejeição por assinatura/pacote/versão,
  rejeição vinda do adb, dispositivo não limpo, APK não depurável, `--dry-run`, sem dispositivo;
- o script nunca chama `uninstall`, `pm clear` nem instala sem `-r`.

Os testes do script usam `tests/helpers/fake-adb.js` (adb simulado), `fake-aapt2.js` e
`fake-apksigner.js`. As APKs dos testes são ficheiros JSON com os metadados de teste; o script real
lê APKs verdadeiras com `aapt2`/`aapt` e `apksigner`.

## 1. App de demonstração (versões A e B)

Duas versões da mesma app Android pequena com WebView e dados fictícios:

| | Versão A | Versão B |
| --- | --- | --- |
| Flavor | `a` | `b` |
| `applicationId` de teste | `com.fluentia.world.bench` | `com.fluentia.world.bench` (o mesmo) |
| `versionCode` | 1 | 2 (crescente) |
| `versionName` | `1.0-bench-A` | `2.0-bench-B` |
| Formato guardado | v1 (antigo) | v2 (novo), com migração v1 → v2 |
| Build type | `debug` (teste) | `debug` (teste) |

- A interface WebView vive em `app/src/main/assets/www/` e usa `bench-core/` (JavaScript ESM),
  servido localmente por `WebViewAssetLoader` em `https://appassets.androidplatform.net/assets/`.
  A app não pede permissão de rede e bloqueia carregamentos de rede.
- O estado fica num único ficheiro privado da app: `files/fluentia-bench-state.json`.
  A escrita é atómica (ficheiro temporário + `fsync` + `rename`); o original nunca é apagado antes
  de o novo estar completo.
- A versão A lê v1 e não escreve. A versão B, ao abrir, migra v1 → v2 e grava; se o ficheiro já for
  v2, não escreve; se o formato for desconhecido ou o JSON estiver inválido, mostra o erro, não
  altera nem apaga o ficheiro.

### Ponto de teste (nunca em produção)

O ponto de teste está **apenas** em `app/src/debug/`:

- `BenchControlReceiver`, exportado só no build type `debug`, com as ações
  `com.fluentia.world.bench.action.BENCH_SEED`, `BENCH_DUMP`, `BENCH_FAULT`,
  `BENCH_CLEAR_FAULT` e `BENCH_INFO`;
- `BENCH_DUMP` escreve `files/bench-dump.json` com `versionCode`, `versionName`, `schemaVersion`,
  `migrationCount`, `rawHash`, `fault`, `readAt` e o texto bruto. O script lê-o com
  `adb exec-out run-as <pacote> cat files/bench-dump.json` — sem tocar no ecrã nem depender de
  coordenadas;
- `BENCH_SEED --es fixture seed-v1` copia os dados de prova; `fixture unknown-format-v99` copia o
  formato desconhecido;
- `BENCH_FAULT --es mode before-write|after-write|none` simula a interrupção antes ou depois de
  guardar.

O `src/main/` não contém o receiver nem ações `BENCH_*`. Um build `release` não inclui `src/debug`,
logo o ponto de teste não existe numa versão de produção. O script também recusa APKs com
`android:debuggable=false`.

## 2. Dados de prova e migração

`fixtures/seed-v1.json` (formato antigo, v1) tem:

- progresso por nível 1–4 (`completed`, `bestScore`, `stars`, `attempts`), com níveis concluídos e
  em curso;
- 4 favoritos (`word-bank`, `word-spring`, `word-match`, `word-light`);
- sessão suspensa com resposta por enviar: `sessao-demo-2026-12-20`, nível 3, pergunta 4,
  `pendingAnswer: "juros compostos"`, `savedAt: "2026-12-20T17:45:00.000Z"`;
- preferências de voz: `enabled: true`, `rate: 0.9`, `pitch: 1.05`, `language: "en-US"`.

A migração v1 → v2:

- converte `progress.levels` de objeto para lista ordenada por nível;
- move `voice.language` para `voice.locale`;
- mantém `userId`, progresso, favoritos, sessão suspensa e preferências de voz;
- acrescenta `migration: { fromVersion: 1, appliedAt, migrationId, count: 1 }`;
- preserva campos extra de v1, de `progress` e de `voice`.

`openState` só escreve quando o estado é v1 e a app é v2. Se `writeState` falhar:

- **antes de guardar**: `persisted: false`; o ficheiro v1 fica intacto; a abertura seguinte volta a
  migrar (uma vez, com sucesso);
- **depois de guardar**: `persisted: true`; o ficheiro já é v2 com `migration.count = 1`; a abertura
  seguinte devolve `already-migrated` e não escreve.

Um `schemaVersion` desconhecido (por exemplo 99), `schemaVersion` em falta, JSON inválido ou um v2
inválido devolvem `blocked`; o ficheiro não é escrito nem apagado. Não há reset silencioso.

## 3. Script local

```bash
node tools/update-bench.js \
  --apk-a caminho/app-a-debug.apk \
  --apk-b caminho/app-b-debug.apk \
  --device <serial> \
  --report docs/relatorios/meu-teste.json
```

Opções principais: `--adb`, `--aapt2`, `--apksigner`, `--package`, `--activity`, `--receiver`,
`--scenario success|migration-failure|after-write-interruption|unknown-format`, `--timeout`,
`--dry-run`, `--help`.

O que faz:

1. Localiza `adb` e lista dispositivos. Sem `adb` ou sem dispositivo autorizado, termina com
   código 0 e regista `resultado: "nao-executada"`, `instalacaoPorCima: "NAO_EXECUTADA"`.
2. Classifica o dispositivo (ver secção 7).
3. Lê as duas APKs com `aapt2`/`aapt` e `apksigner` (se disponível): pacote, `versionCode`,
   `versionName`, `android:debuggable`, certificado SHA-256.
4. Recusa APKs que não sejam de teste (`debuggable=false`) ou com metadados ilegíveis.
5. Se o dispositivo já tiver o pacote numa versão diferente da A, para sem desinstalar nem limpar
   dados (é preciso um dispositivo/emulador limpo para começar por A).
6. Instala A com `adb install -r`, semeia os dados de prova e lê o estado antes.
7. Antes de instalar B, compara pacote, `versionCode` e certificado. Se houver incompatibilidade,
   **para**, explica o motivo, relê o estado (A continua instalada) e confirma que os dados estão
   intactos (`dadosPreservados: true`). Nada é instalado nem desinstalado.
8. Instala B com `adb install -r` (por cima, mantendo dados). Se o `adb` rejeitar, classifica a
   mensagem (`INSTALL_FAILED_UPDATE_INCOMPATIBLE` → assinatura, `INSTALL_FAILED_VERSION_DOWNGRADE`
   → versão, conflito de pacote → pacote), para e explica, sem contornar.
9. Abre B, espera pela migração e lê o estado depois via ponto de teste.
10. Reabre B e confirma que o ficheiro não mudou (`rawHash` igual), que `migration.count` continua 1
    e que os dados de negócio são iguais aos de antes.
11. Escreve um relatório JSON e Markdown (`--report`).

Códigos de saída: `0` passou / não executada / dry-run; `1` erro ou bloqueio; `2` atualização
rejeitada (assinatura, pacote ou versão); `3` dados perdidos ou migração falhada.

**Nunca executa `adb uninstall` nem `pm clear`.** Só usa `adb install -r` para instalar/atualizar.
Se a atualização for rejeitada, não tenta contornar com desinstalação, limpeza de dados, `-d` ou
outro utilizador.

## 4. Casos incluídos

Relatórios em `docs/relatorios/` (JSON e Markdown), gerados com `node tools/make-examples.js` usando
o adb simulado — por isso todos indicam `simulado: true` e `instalacaoPorCima: "NAO_EXECUTADA"`,
exceto os que representam rejeição (`instalacaoPorCima: "rejeitada"`):

| Relatório | Cenário | Resultado |
| --- | --- | --- |
| `sucesso` | A instalada, dados semeados, B por cima, migração, reabertura | passou; dados preservados; migração 1 vez |
| `falha-recuperavel` | Falha antes de guardar na 1.ª abertura de B; 2.ª abertura migra | passou; v1 intacto; recuperada |
| `interrupcao-depois-de-guardar` | B grava v2 e o processo é interrompido antes de confirmar; reabertura | passou; v2 com `count=1`; não migra outra vez |
| `formato-desconhecido` | Estado v99; B abre e não altera o ficheiro | passou; migração bloqueada; ficheiro intacto |
| `rejeitada-assinatura` | B com outro certificado de teste | rejeitada (assinatura); dados de A intactos |
| `rejeitada-pacote` | B com outro `applicationId` | rejeitada (pacote); dados de A intactos |
| `rejeitada-versao` | B com `versionCode` não crescente | rejeitada (versão); dados de A intactos |
| `nao-executada-sem-dispositivo` | Sem dispositivo ligado | não executada; procedimento pronto |
| `emulador-android` / `aparelho-fisico` | Classificação de dispositivo (adb simulado) | passou; instalação marcada não executada |

Em Android real, os mesmos cenários produzem `instalacaoPorCima: "executada"` e `simulado: false`.

## 5. Gerar as APKs de teste (quando houver Android SDK)

Neste ambiente não foi possível. Num ambiente com JDK 17, Android SDK (API 35) e Gradle 8.9+ ou
Android Studio:

```bash
cd android-update-bench
./tools/make-test-keystore.sh          # cria keys/bench-test.p12 (chave de teste, PKCS12)
gradle :app:assembleADebug :app:assembleBDebug
```

As APKs ficam em `app/build/outputs/apk/a/debug/` e `app/build/outputs/apk/b/debug/`. O Gradle
também pode ser executado pelo Android Studio (abrir a pasta `android-update-bench`). O projeto não
inclui `gradle-wrapper.jar`; use o Gradle/Android Studio instalado.

Para gerar APKs que testam a rejeição (só com chave de teste):

```bash
# Rejeição por assinatura: B assinada com outra chave de teste
BENCH_KEYSTORE=keys/bench-test-other.p12 gradle :app:assembleBDebug

# Rejeição por pacote: B com outro applicationId
BENCH_APPLICATION_ID=com.fluentia.world.bench.outro gradle :app:assembleBDebug

# Rejeição por versão: B com versionCode 1 (não crescente)
BENCH_VERSION_B=1 gradle :app:assembleBDebug
```

`tools/make-test-keystore.sh` só cria `keys/bench-test.p12`; para a outra chave, copie o comando do
script com `BENCH_STORE_PASSWORD`/`BENCH_KEY_ALIAS` diferentes e guarde como
`keys/bench-test-other.p12`. Nunca use estas chaves no Fluentia real.

## 6. Procedimento num dispositivo real

1. Ligue um emulador Android ou um aparelho físico e autorize a depuração USB (`adb devices` deve
   mostrar `device`). Use um dispositivo/emulador limpo para o teste (sem a app de teste instalada,
   ou apenas com a versão A).
2. Instale as APKs de teste A e B assinadas com a mesma chave de teste (ou real, no caso do
   Fluentia) e com `versionCode` crescente.
3. Corra:

   ```bash
   node tools/update-bench.js \
     --apk-a <A.apk> --apk-b <B.apk> \
     --report docs/relatorios/meu-teste.json
   ```

4. Leia o resumo no terminal e o relatório. Para o cenário de falha recuperável, use
   `--scenario migration-failure`. Para interromper depois de guardar, use
   `--scenario after-write-interruption`. Para o formato desconhecido, use
   `--scenario unknown-format`.
5. Para testar a rejeição sem perda de dados, use uma APK B gerada com uma das variações da secção 5.
   O script para, explica o motivo e confirma que o estado de A ficou igual.

## 7. Simulador, emulador Android e aparelho físico

O relatório separa três situações:

| `ambiente` | Como é detetado | Significado |
| --- | --- | --- |
| `simulador-local` | `ro.build.characteristics=bench-simulator` | Ensaio do script com adb simulado (`tests/helpers/fake-adb.js`). Não é Android real. `simulado: true`, `instalacaoPorCima: "NAO_EXECUTADA"`. |
| `emulador-android` | `ro.kernel.qemu=1` ou hardware `goldfish`/`ranchu`/`cuttlefish` ou `characteristics` com `emulator` | Emulador Android (AVD, Genymotion, etc.). Instalação real: `instalacaoPorCima: "executada"`. |
| `aparelho-fisico` | Android com `ro.kernel.qemu=0` e sem marcas de emulador | Aparelho Android real. Instalação real: `instalacaoPorCima: "executada"`. |

Um simulador iOS não instala APKs Android; o script só trabalha com dispositivos visíveis no `adb`.
O adb simulado dos testes usa `ro.bench.simulated=1` para que o relatório nunca apresente um ensaio
como instalação real; com emulador/aparelho real essa propriedade não existe.

## 8. Ligar a bancada ao Fluentia real

Condições para substituir a demo pelo Fluentia, sem código privado nem chave real neste repositório:

1. **Duas APKs de teste do Fluentia** assinadas com a mesma chave (a de release, guardada fora do
   repositório; nunca nesta bancada) e com o mesmo `applicationId` real, com `versionCode` de B
   maior do que o de A. As duas têm de ser builds de teste com `android:debuggable=true`, porque o
   ponto de teste usa `run-as` e `am broadcast`.
2. **Ponto de teste só no build de teste**: copiar `BenchControlReceiver` e o bloco de debug do
   manifesto para um source set de debug/teste do Fluentia. As ações `BENCH_*` têm de usar o
   `applicationId` real (`<applicationId>.action.BENCH_*`) ou o script tem de ser adaptado. O
   receiver nunca pode entrar no build de produção. Confirmar com `aapt2 dump badging` que o
   release não tem `debuggable` e que o receiver não está no manifesto de release.
3. **Leitura/escrita do estado real**: a bancada usa `files/fluentia-bench-state.json` e
   `files/bench-dump.json`. No Fluentia, o adaptador (`BenchStore` ou equivalente) tem de ler e
   escrever o armazenamento real (por exemplo o mesmo ficheiro JSON ou o armazenamento da app),
   mantendo escrita atómica. O dump tem de devolver o estado real e o hash.
4. **Módulos de migração**: o Fluentia tem de chamar `openState`/`ensureMigrated` (ou portar a mesma
   lógica) no arranque, com a versão de formato da app, e gravar só quando migra. A lógica de
   `bench-core/` pode ser copiada para a app real; o ponto importante é manter o marcador de
   migração (`migration.count = 1`), a validação de v2 e o bloqueio de formatos desconhecidos.
5. **Ajustar o script**: `--package <applicationId-real>`, `--activity <activity-real>`,
   `--receiver <classe-do-receiver-de-teste>`, e confirmar que o nome do ficheiro de estado/dump
   corresponde ao adaptador. O script já usa o pacote lido das APKs para construir as ações.
6. **Ambiente**: Android SDK platform-tools (`adb`), build-tools (`aapt2`, `apksigner`), um
   emulador ou aparelho físico. Usar apenas dados de teste e uma conta/dispositivo de teste.
7. **Nomes de chaves/formato**: se o formato real do Fluentia for diferente de `seed-v1.json`,
   substituir `fixtures/seed-v1.json`, `validateV1`, `migrateV1ToV2`, `validateV2` e
   `extractBusinessState` pelos campos reais, mantendo os invariantes: progresso por nível,
   favoritos, sessão suspensa com resposta por enviar, preferências de voz, migração idempotente
   e bloqueio de formato desconhecido.

O que **não** deve ser feito: incluir o ponto de teste em produção; usar a chave de assinatura real
neste repositório; desinstalar ou limpar dados para forçar uma atualização; usar dados reais de
alunos; publicar APKs; saltar a revisão humana dos dados.

## 9. Limitações e o que não foi testado

- **Sem Android SDK/Java/Gradle/adb/emulador/aparelho**: as APKs A e B não foram compiladas, o
  código Android não foi compilado e a instalação por cima ficou **NÃO EXECUTADA**.
- Os relatórios de `docs/relatorios/` são de ensaio com adb simulado; não provam comportamento real
  do Android nem de um aparelho físico.
- Não foram testados: WebView num Android real, `WebViewAssetLoader`, `run-as`, `am broadcast`,
  `aapt2`, `apksigner`, assinatura PKCS12 no Gradle, Android 24–35, Android 11+ com restrições de
  armazenamento, vários utilizadores/perfis, atualização por Play Store/App Bundle.
- O formato v1/v2 e os dados são fictícios; o Fluentia real precisa da adaptação da secção 8.
- O simulador de adb não substitui um teste de atualização real. Quando houver Android, seguir a
  secção 6 e guardar os relatórios obtidos.

## 10. Demo web (opcional, sem Android)

`demo-web/` tem uma página offline que usa a mesma `bench-core/` e um backend em `localStorage`
para mostrar o fluxo A → B, a falha antes/depois de guardar e o formato desconhecido no browser.
Abrir com um servidor local (os módulos ES não carregam por `file://`):

```bash
node tools/serve-web.js    # http://localhost:3010/demo-web/
```

A demo web não é a app Android nem substitui a instalação por cima.

## Decisões e segurança

- O ponto de teste está isolado em `src/debug`; o script recusa APKs sem `android:debuggable=true`.
- O script nunca desinstala nem limpa dados; usa apenas `adb install -r`. Se o dispositivo não
  estiver limpo, para e pede um dispositivo novo.
- A comparação é semântica (progresso, favoritos, sessão, voz), não depende do formato nem da ordem
  do JSON. O idempotência é confirmada pelo hash do ficheiro e por `migration.count`.
- A escrita é atómica; uma falha antes de guardar deixa o formato antigo intacto; uma falha depois
  de guardar deixa o formato novo e não repete a migração.
- Um formato desconhecido ou corrompido nunca é substituído por um estado vazio.
