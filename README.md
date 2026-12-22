# FLUENTIA WORLD — Áudio offline, validador de conteúdos e motor de revisão

Este repositório tem três módulos independentes, todos sem dependências e sem integração com o Fluentia:

1. **Áudio offline que não bloqueia a aprendizagem** (documentado em [docs/audio-offline.md](docs/audio-offline.md)).
2. **Validador de conteúdos antes da integração** (documentado em [docs/validador-conteudos.md](docs/validador-conteudos.md)).
3. **Motor de revisão espaçada por aceção** (módulo anterior, documentado mais abaixo).

Nada foi integrado, publicado ou compilado remotamente. Todos os dados são fictícios.

---

## Áudio offline que não bloqueia a aprendizagem

Módulo autónomo para exercícios de audição: o leitor procura cada gravação pelo `recordingId` num catálogo de ficheiros locais e nunca usa serviços externos, voz de sistema nem gravações alternativas descarregadas da rede. Se o ficheiro faltar, estiver ilegível ou o browser bloquear a reprodução, mostra o motivo e oferece repetir ou saltar sem gastar tentativa nem perder pontos. A documentação completa e o ponto de ligação ao exercício existente estão em [`docs/audio-offline.md`](docs/audio-offline.md).

```bash
node --test                       # 111 testes (31 de áudio + 80 dos módulos anteriores)
node tools/audio-serve.js         # demonstração em http://localhost:3007/audio/ (ou npm run audio:serve)
node tools/build-audio-sounds.js  # regenera os 3 WAVs sintéticos de teste (ou npm run audio:sounds)
```

- **Leitor** (`src/audio/`): `createAudioPlayer`, catálogo local validado (rejeita URLs externas e caminhos fora da aplicação), adaptador `HTMLAudioElement` e erros distintos (`RECORDING_NOT_IN_CATALOG`, `AUDIO_FILE_MISSING`, `AUDIO_UNREADABLE`, `PLAYBACK_BLOCKED`, `PLAYBACK_FAILED`).
- **Demonstração para telemóvel** (`audio/`): três sons WAV sintéticos locais (`audio/sounds/`), catálogo `audio/catalog.json`, interface, service worker próprio (`audio/sw.js`, cache `fluentia-audio-demo-v3`) e controlador da demo. Os pontos (10 por resposta certa) existem apenas na demo para provar que falhas de áudio, repetições e saltos não penalizam; o leitor não conhece pontuação.
- **Comportamento verificado no browser do ambiente** (Chrome, via HTTPS): os três sons tocam e terminam; toques rápidos em «Ouvir» criam uma só reprodução; mudar de pergunta ou saltar durante a reprodução para o áudio anterior; respostas certas/erradas e resumo funcionam. Com a rede desligada por emulação do browser, a página recarrega da cache, o som toca a partir da cache e os três erros (ficheiro em falta, áudio ilegível, reprodução bloqueada) mostram a mensagem própria e permitem saltar com 0 tentativas e 0 pontos.
- **Não testado:** Android físico, modo avião real, leitor de ecrã e outros browsers. A lista curta de validação em modo avião está em [`docs/audio-offline.md`](docs/audio-offline.md#lista-para-validar-em-modo-avião).
- **Fora do âmbito:** integração na aplicação atual, compilação ou publicação de APK e gravações reais. Os três sons de teste são sinais sintéticos, não voz nem conteúdo linguístico.

![Demonstração de audição offline](docs/captura-audio-demo.png)

---

## Validador de conteúdos antes da integração

Ferramenta em Node.js, sem dependências, para verificar lotes de cartões de inglês antes de os integrar. Separa **bloqueios objetivos** de **avisos para revisão humana** e nunca declara que uma tradução é natural só porque o ficheiro passou nos testes.

### Comandos para reproduzir

```bash
node --test
node tools/content.js validate data/content/lote-demo.json --distributed data/content/lote-anterior.json
node tools/content.js compare data/content/lote-anterior.json data/content/lote-demo.json
node tools/content.js report data/content/lote-demo.json --base data/content/lote-anterior.json --out docs/relatorio-conteudos.html
# atalhos: npm run content:validate | npm run content:compare | npm run content:report
# opcional: node tools/benchmark-content.js (lote sintético de 10 000 cartões)
```

O relatório offline já gerado está em [`docs/relatorio-conteudos.html`](docs/relatorio-conteudos.html). Abra-o diretamente no browser: não tem recursos externos, não faz pedidos de rede e não tem dependências. A documentação completa (formato JSON, regras, códigos, comparação, tempos medidos e limites) está em [`docs/validador-conteudos.md`](docs/validador-conteudos.md).

### O que foi entregue

- **Formato JSON `fluentia-world.content` v1:** palavras, aceções com ID estável e tradução PT-PT, definições bilingues, exemplos bilingues referenciados por `senseId`, e perguntas nas duas direções (`en-pt`, `pt-en`) com opções, respostas aceites, `exampleIds` ordenado (o primeiro é o exemplo mostrado depois do acerto) e explicação.
- **Validador** (`src/content/validator.js`): deteta IDs duplicados, perguntas sem aceção, respostas aceites presentes em duas opções ou fora das opções, exemplos associados ao sentido errado por referência, cartões sem exemplo, tradução canónica não aceite, IDs já distribuídos removidos ou reatribuídos e estrutura inválida. Bloqueios (`bloqueio`) são objetivos; avisos (`aviso`) pedem revisão humana. Todos os cartões recebem `NATURALNESS_UNVERIFIED`; `requiresHumanReview` é sempre `true`.
- **Comparação** (`src/content/compare.js`): acrescentados, alterados (com antes/depois) e retirados; destaca respostas aceites removidas/acrescentadas e alterações de IDs com risco para o progresso (`ID_RENAMED_SUSPECTED`, `ID_REMOVED`, `ID_IDENTITY_CHANGED`). Não altera nem corrige os originais.
- **Relatório HTML offline** (`docs/relatorio-conteudos.html`): resumo, tabela de bloqueios e avisos com filtros por gravidade, direção de tradução, origem e pesquisa, secção de comparação e tabela dos 60 cartões; CSS e JavaScript inline, sem URLs externas.
- **Demonstração com 60 cartões** (`data/content/lote-demo.json`): 24 palavras, 30 aceções, 30 cartões `en-pt` e 30 `pt-en`; 6 palavras com vários sentidos (`interest`, `bank`, `spring`, `match`, `light`, `bark`), acentos, variantes PT-PT aceites e erros intencionais. O lote anterior (`data/content/lote-anterior.json`) serve para a comparação e como registo de IDs já distribuídos.
- **Testes** (`tests/content-*.test.js`): 25 testes novos (13 validador, 7 comparação, 5 relatório/CLI/sintético). Total na altura desta entrega: **80 testes, 80 passaram, 0 falharam** (Node v24.22.1, 21/12/2026); com o módulo de áudio, a suite completa tem **111 testes**.

### Resultado da demonstração

- Validação com IDs distribuídos: **7 bloqueios e 67 avisos** (60 de naturalidade não verificada, 6 de variantes PT-PT, 1 de forma marcada `banheiro`).
- Erros intencionais: exemplo de interesse pessoal primeiro no cartão de **juros** (`card-interest-finance-en-pt`, `exampleIds[0]`); pergunta sem aceção (`card-clock-device-pt-en`); `fósforo`/`fosforo` na mesma resposta em duas opções (`card-match-fire-en-pt`); cartão sem exemplo (`card-peach-fruit-pt-en`); resposta aceite `jornada` fora das opções (`card-journey-trip-en-pt`); ID de exemplo duplicado (`examples[30].id`); ID já distribuído perdido (`card-ticket-old-en-pt` → `card-ticket-pass-en-pt`).
- Comparação: **1 acrescentado, 1 alterado, 1 retirado**; 2 bloqueios — `ID_RENAMED_SUSPECTED` (perda/renomeação de ID) e `ACCEPTED_ANSWER_REMOVED` (`card-queue-line-en-pt`: a resposta aceite `bicha` foi retirada sem mudar a pergunta nem as opções, que continuam a apresentar `bicha`).
- Relatório: **9 bloqueios e 67 avisos (76 achados)**. Filtros acionados no Chrome do ambiente: bloqueios → 9; bloqueios + `PT → EN` → 2; avisos + `PT → EN` → 30; origem comparação → 2; limpar → 76.
- Lote sintético no teste: **4 000 cartões** — validação 41,5 ms, comparação 28,2 ms, relatório HTML 378,5 ms (7,08 MB). Benchmark adicional com **10 000 cartões**: validação 115,7 ms (99,7 ms com 10 000 IDs distribuídos), comparação 69,9 ms, relatório 1 712,6 ms (17,68 MB), total 1 997,9 ms. Medições únicas, dependentes da máquina.

### O que ficou por testar

- Conteúdo real do Fluentia (não foi usado nem pedido) e integração no jogo.
- Naturalidade, adequação PT-PT, registo e semântica das traduções, exemplos e explicações: exigem revisão humana; a ferramenta só assinala.
- Exemplos com referência correta mas texto semanticamente errado, e variantes PT-PT fora da heurística de formas brasileiras.
- Lotes reais com mais de 10 000 cartões.
- Relatório aberto por `file://`, noutros browsers, em telemóvel ou com leitor de ecrã (os filtros foram testados no Chrome do ambiente, via servidor local).
- Alterações a palavras/aceções como entidades próprias na comparação (a validação do lote novo apanha a tradução canónica não aceite e exemplos referenciados alterados são assinalados nos cartões).

![Relatório offline do validador de conteúdos](docs/captura-relatorio-conteudos.png)

---

# Módulo anterior — Motor de revisão espaçada por aceção

Módulo autónomo, sem dependências, para rever vocabulário **por aceção e por direção**. Acertar “juros” → “interest” não altera o progresso de “interesse” → “interest”, nem o da direção inversa “interest” → “juros”.

Inclui:

- motor de agendamento puro em JavaScript (ES modules), com relógio injetável;
- interface web offline para Android e teclado (HTML + CSS + JS, sem dependências);
- exportação e importação do progresso em JSON com versão de formato;
- demonstração com 24 cartões fictícios (6 palavras com duas aceções cada);
- testes com `node --test` e este README.

**Não há integração real com nenhuma app.** O ponto de ligação está documentado na secção [Ponto de ligação à app](#ponto-de-ligação-à-app).

---

## Arranque rápido

Requisito: Node.js 20 ou mais recente (executado em Node v24.22.1). Não é preciso `npm install`: o projeto não tem dependências.

```bash
node --test            # testes (ou: npm test)
node tools/serve.js    # demonstração em http://localhost:3006 (ou: npm start)
```

`tools/serve.js` aceita `PORT` (por omissão `3006`) e `HOST` (por omissão `0.0.0.0`). É um servidor estático mínimo em `node:http`, só para a demonstração local.

### Estrutura

```
index.html                  página da demonstração
manifest.webmanifest        metadados da app web
sw.js                       service worker (cache offline)
icons/icon.svg              ícone
web/
  app.js                    camada de DOM (fina); toda a lógica está no controlador
  controller.js             controlador sem DOM: sessão, vistas, persistência, importação
  styles.css                estilos (mobile-first, foco visível, botões ≥ 48 px)
src/
  engine.js                 motor puro: chaves, baralho, respostas, agendamento, fila, tentativas
  state.js                  estado: tentativas → progresso, sessão, rascunho, validação
  portability.js            exportar, validar, importar e fundir JSON
  storage.js                adaptador tolerante a falhas para armazenamento local
data/demo-deck.json         12 aceções (6 palavras × 2 sentidos); gera 24 cartões
tests/
  engine.test.js            motor
  state.test.js             estado e sessão
  portability.test.js       JSON, conflitos, idempotência
  controller.test.js        interface (controlador), retoma, duplo toque, armazenamento
  fixtures/                 dois ficheiros JSON de exemplo (um válido, um de versão 2)
tools/serve.js              servidor estático local sem dependências
docs/                       capturas de ecrã e um backup exportado pela interface
```

---

## Regras do motor

### Cartões e chaves

- Cada aceção (`id`) gera dois cartões: `en-pt` (EN → PT) e `pt-en` (PT → EN).
- A chave estável é `cardKey(senseId, direction)` = `"<id-da-aceção>:<direção>"`, por exemplo `interest-finance:pt-en` e `interest-finance:en-pt`.
- A demonstração tem 12 aceções × 2 direções = **24 cartões** (6 palavras com duas aceções cada: `interest`, `bank`, `spring`, `match`, `light`, `bark`).
- O progresso é guardado por chave. Não há nenhum estado partilhado entre aceções da mesma palavra nem entre direções.

### Agendamento

- Intervalos: **1, 3, 7, 14 e 30 dias**, em UTC. 1 dia = `86 400 000` ms; não há horário de verão em UTC.
- **Acerto**: avança um degrau. 1.º acerto → vence em 1 dia; 2.º → 3 dias; 3.º → 7; 4.º → 14; 5.º → 30. Do 5.º acerto em diante mantém 30 dias. `step` vai de 0 a 5; `step = 5` significa **dominado**.
- **Erro**: volta ao início (`step = 0`) e `dueAt = answeredAt + 10 minutos`.
- **Vencimento**: o cartão está vencido quando `dueAt <= agora`. No instante exato de `dueAt` já está vencido; 1 ms antes não.
- Um cartão novo (sem estado) está sempre elegível.
- Datas guardadas: texto ISO UTC canónico, `AAAA-MM-DDTHH:MM:SS.sssZ`.

### Ordem da fila (`dueQueue`)

1. Só entram cartões vencidos, da direção pedida (`all`, `en-pt` ou `pt-en`) e que não estejam em `seenKeys` (vistos na sessão).
2. Cartões com prazo real (`dueAt`) vêm primeiro, por prazo crescente.
3. Empate de prazo: desempate pela chave estável (ordem lexicográfica por unidades de código; as chaves são ASCII).
4. Cartões novos (sem estado) não têm prazo: vêm depois dos vencidos, também por chave estável.

### Sessão e respostas

- `startSession` escolhe a primeira pergunta da fila, marca-a como vista (`seenKeys`) e gera `current = { key, attemptId, shownAt }`.
- **Nenhum cartão é apresentado duas vezes na mesma sessão**, mesmo que erre e fique elegível 10 minutos depois. Numa sessão nova, o cartão errado volta a aparecer quando os 10 minutos passarem.
- `submitResponse` é **idempotente por `attemptId`**: uma segunda submissão da mesma pergunta (duplo toque, retoma depois de guardar) devolve `duplicate: true` e não cria outra tentativa.
- `continueSession` só avança se a pergunta atual estiver respondida; sem cartões elegíveis, a sessão fica concluída (`current: null`) e mostra o resumo.
- **Respostas**: comparação sem distinção de maiúsculas, sem acentos, sem pontuação e com espaços colapsados (`"  Margem! "` = `"margem"`; `"FOSFORO"` = `"fósforo"`). Resposta vazia ou “Não sei” conta como erro. Sinónimos aceites podem ser declarados em `acceptedEn` / `acceptedPt`.
- **Rascunho**: `session.draft` guarda o texto do campo de resposta; é limpo ao responder e ao avançar.

### Estrutura do estado ativo

Guardado em `localStorage`, chave `fluentia-world.review.state.v1`:

```json
{
  "stateVersion": 1,
  "attempts": [ /* histórico de tentativas; fonte de verdade */ ],
  "progress": { /* derivado: última tentativa por cartão */ },
  "session": {
    "id": "s-…", "direction": "en-pt", "startedAt": "…",
    "seenKeys": ["…"], "current": { "key": "…", "attemptId": "…", "shownAt": "…" },
    "draft": "…", "answeredAttemptIds": ["…"]
  },
  "preferences": { "direction": "all" }
}
```

O progresso por cartão é sempre recalculado a partir das tentativas (a tentativa mais recente de cada cartão, por `answeredAt` e desempate por `id`). O campo `progress` guardado é informativo e é ignorado ao restaurar.

---

## Interface web

Ecrãs:

- **Início**: número de cartões a rever para a direção escolhida, seletor de direção (Mista, EN → PT, PT → EN) com contagem em cada opção, cartões dominados, exportar/importar.
- **Pergunta**: direção, cartões por responder, termo, pista de sentido (que não contém a resposta), campo de resposta com foco automático, botões “Responder” e “Não sei”, “Terminar sessão”.
- **Resposta**: “Certo!” ou “Ainda não.”, resposta certa, resposta dada, explicação da tradução (e do outro sentido da palavra), próxima revisão, aviso de cartão dominado, botão “Continuar”.
- **Resumo**: cartões respondidos, certos e errados, dominados, próxima sessão, mudar direção.

Comportamento relevante:

- **Atualizar a página** não muda a pergunta em curso: a sessão, o `attemptId` corrente e o rascunho estão no estado guardado. Se a resposta já tiver sido submetida, a página mostra o mesmo feedback e não volta a contar a tentativa.
- **Duplo toque** em “Responder” ou em “Continuar” não conta nem avança duas vezes (o controlador é idempotente e o botão é substituído no ecrã).
- **Teclado**: Enter no campo envia a resposta; depois de responder, o foco vai para “Continuar”; Enter nesse botão avança. Os rádios de direção são focáveis e o foco mantém-se após a mudança.
- **Android**: botões com pelo menos 48 px de altura, `touch-action: manipulation`, campo com `autocapitalize="none"`, `autocorrect="off"`, `spellcheck="false"`, `enterkeyhint="done"`.
- **Offline**: todos os recursos são locais. O service worker (`sw.js`, cache `fluentia-world-v2`) guarda os ficheiros da app e o baralho (12 recursos). O service worker só regista em `localhost` ou HTTPS; por `file://` os módulos ES não carregam, por isso usa-se `node tools/serve.js`. Em Android servido por HTTP simples na rede local, a app funciona mas o service worker não regista.
- Ao alterar ficheiros estáticos, muda o nome de `CACHE_NAME` em `sw.js` para os clientes receberem a versão nova.

### Falhas de armazenamento

| Situação | Comportamento |
| --- | --- |
| `localStorage` bloqueado na leitura | Arranca vazio, mostra aviso; iniciar, escrever, responder e avançar continuam a funcionar em memória. |
| `setItem` falha (cota, permissões, simulação) | O estado em memória avança e a faixa de aviso informa que não foi possível guardar. |
| Armazenamento volta a funcionar | A gravação seguinte guarda o estado completo (incluindo o que falhou antes) e o aviso desaparece. |
| JSON guardado corrompido ou com versão desconhecida | Arranca vazio e avisa; não lança. O valor antigo só é substituído na primeira gravação bem-sucedida. |

Limitação conhecida: várias abas abertas em simultâneo não são sincronizadas; a última gravação prevalece.

---

## Exportação e importação

### Formato (versão 1)

```json
{
  "format": "fluentia-world.review",
  "formatVersion": 1,
  "exportedAt": "2026-12-21T03:10:35.110Z",
  "attempts": [
    {
      "id": "a8613735-c1ed-4937-89b9-cc76db0abaa3",
      "key": "bank-institution:en-pt",
      "direction": "en-pt",
      "response": "ban",
      "correct": false,
      "answeredAt": "2026-12-21T03:08:53.915Z",
      "stepAfter": 0,
      "dueAtAfter": "2026-12-21T03:18:53.915Z"
    }
  ]
}
```

O ficheiro exporta só as tentativas (o progresso deriva delas). A sessão, o rascunho e as preferências ficam no dispositivo. Um exemplo real exportado pela interface está em [`docs/exemplo-backup.json`](docs/exemplo-backup.json).

### Validação

`parseImport` / `importAttempts` validam o ficheiro **inteiro** antes de alterar o estado. Basta um erro para recusar tudo; o estado ativo e o armazenamento ficam iguais. Códigos de erro:

- `INVALID_INPUT`, `INVALID_JSON`, `INVALID_DOCUMENT` — não é texto, não é JSON ou não é um objeto;
- `INVALID_FORMAT` — `format` diferente de `fluentia-world.review`;
- `MISSING_VERSION`, `INVALID_VERSION`, `UNSUPPORTED_VERSION` — versão em falta, não inteira ou diferente de 1 (por exemplo, versão 2);
- `MISSING_EXPORTED_AT`, `INVALID_EXPORTED_AT`, `MISSING_ATTEMPTS`, `INVALID_ATTEMPTS`;
- `INVALID_ATTEMPT` — campos inválidos; a coerência também é verificada: um erro tem `stepAfter = 0` e `dueAtAfter = answeredAt + 10 min`; um acerto tem `stepAfter` entre 1 e 5 e `dueAtAfter = answeredAt + intervalo(stepAfter)`; datas em ISO UTC canónico; direção igual à da chave;
- `DUPLICATE_ATTEMPT_ID` — o mesmo `id` duas vezes dentro do ficheiro.

Cada erro traz `{ code, path, message }` (ex.: `path: "attempts[2].dueAtAfter"`).

### Conflitos e idempotência

- As tentativas são fundidas por união de `id`. Importar o mesmo ficheiro duas vezes (ou dez) não duplica nada: a segunda importação devolve `added: 0` e `duplicates: n`.
- Se o mesmo cartão tem tentativas no estado ativo e no ficheiro, o progresso fica com a **tentativa mais recente desse cartão** (`answeredAt`; empate por `id`). O histórico guarda todas as tentativas, sem duplicados.
- Se o mesmo `id` existir nos dois lados, a tentativa local prevalece (o `id` identifica a tentativa).
- A importação **não substitui** a sessão, o rascunho nem as preferências locais. Se a tentativa importada for a resposta da pergunta em curso, o ecrã passa a mostrar o feedback dessa pergunta e a tentativa conta uma só vez.
- Tentativas de cartões que não existem no baralho atual são aceites e preservadas; não entram na fila.

---

## API

Todos os módulos são ES modules, sem dependências e sem estado global. Os instantes aceitam `Date`, milissegundos ou texto ISO; as datas guardadas são sempre texto ISO UTC canónico.

### `src/engine.js` — motor puro

Constantes: `DIRECTIONS` (`['en-pt','pt-en']`), `DIRECTION_LABELS`, `INTERVAL_DAYS` (`[1,3,7,14,30]`), `DAY_MS`, `RELEARN_DELAY_MS` (600 000), `MAX_STEP` (5), `ALL_DIRECTIONS` (`'all'`).

| Função | Descrição |
| --- | --- |
| `toMs(valor)` / `toIso(valor)` | Converte instante para ms / ISO UTC. Lança `TypeError` se inválido. |
| `parseCanonicalIso(texto)` | Devolve ms se for ISO UTC canónico (`…sssZ`); senão `null`. |
| `cardKey(senseId, direction)` | Chave estável `"<id>:<direção>"`. Valida o ID e a direção. |
| `parseCardKey(chave)` / `isValidCardKey(chave)` | Separa `{ senseId, direction }` ou devolve `null`. |
| `buildDeck(senses)` | Valida as aceções e devolve `{ senses, cards, byKey }` (24 cartões na demo). |
| `getQuestion(card)` | Vista da pergunta: `key, senseId, direction, directionLabel, word, term, termLang, hint, hintLang, instruction`. Não expõe resposta nem explicação. |
| `getAnswer(card)` | Vista da resposta: `answer, answerLang, explanation`. |
| `normalizeAnswer(texto)` / `acceptedAnswers(sense, direction)` / `isCorrectAnswer(...)` | Normalização e correção de respostas. |
| `intervalDaysForStep(step)` / `intervalMsForStep(step)` | Intervalo do degrau 1..5. |
| `dueMsOf(entry)` / `isDue(entry, now)` / `isMastered(entry)` / `stepOf(entry)` | Consultas de agendamento. |
| `nextSchedule(previousEntry, correct, now)` | `{ step, dueAt, intervalDays }` para acerto ou erro. |
| `dueQueue(cards, progress, now, { direction, seenKeys })` | Fila ordenada de cartões vencidos não vistos. |
| `countDue(cards, progress, now, options)` | Comprimento da fila. |
| `makeAttempt(state, card, response, { now, attemptId })` | Cria a tentativa (sem a aplicar). |
| `validateAttempt(attempt)` / `validateAttemptList(lista)` | Lista de erros `{ code, path, message }`. |
| `buildProgress(attempts)` | Progresso por cartão a partir da tentativa mais recente de cada um. |
| `sortAttempts(attempts)` / `compareAttempts(a, b)` | Ordena por `answeredAt` e depois `id`. |
| `summarizeAttempts(attempts, keys?)` | `{ total, correct, wrong }`. |

### `src/state.js` — estado, sessão e rascunho

| Função | Descrição |
| --- | --- |
| `createEmptyState()` | Estado inicial (`stateVersion: 1`, `attempts: []`, `progress: {}`, `session: null`, `preferences: { direction: 'all' }`). |
| `serializeState(state)` | Objeto pronto a guardar (inclui `progress` derivado e a sessão com `draft`). |
| `validateStoredState(raw)` | `{ ok, errors, state }`; valida versão, tentativas, preferências e sessão. |
| `applyAttempt(state, attempt)` | Aplica uma tentativa; idempotente por `id`. Devolve `{ state, applied, duplicate }`. |
| `startSession(state, { deck, direction, now, createId })` | `{ ok, started, reason, state }`; `reason`: `SESSION_ACTIVE`, `NO_CARDS`, `BAD_DIRECTION`. |
| `setPreferredDirection(state, direction)` | Muda a direção preferida (`all`, `en-pt`, `pt-en`). |
| `setDraft(state, text)` | `{ state, changed }`; só aceita rascunho enquanto a pergunta não foi respondida (máx. 5000 caracteres). |
| `submitResponse(state, deck, { response, now })` | `{ ok, applied, duplicate, state, attempt, correct, reason? }`. |
| `continueSession(state, deck, { now, createId })` | `{ ok, advanced, finished, state, reason? }`; não avança sem resposta (`UNANSWERED`). |
| `endSession(state)` | Termina a sessão (`session: null`), mantendo o progresso. |
| `sessionStats(state)` | `{ answered, correct, wrong }` da sessão atual. |

### `src/portability.js` — JSON

| Função | Descrição |
| --- | --- |
| `EXPORT_FORMAT`, `EXPORT_FORMAT_VERSION` | `'fluentia-world.review'`, `1`. |
| `exportState(state, { now })` | Objeto exportável `{ format, formatVersion, exportedAt, attempts }`. |
| `createExportFile(state, { now })` | `{ filename, json, payload }`; nome `fluentia-world-progresso-AAAAMMDDTHHMMSSZ.json`. |
| `validateExportPayload(obj)` | `{ ok, errors, attempts }`; valida o objeto inteiro. |
| `parseImport(texto)` | `JSON.parse` + validação; nunca lança. |
| `mergeAttempts(local, imported)` | `{ attempts, added, duplicates }`; união por `id`, local prevalece. |
| `importAttempts(state, textoOuObjeto)` | `{ ok, errors, state, added, duplicates, total? }`; se falhar, devolve o estado ativo intacto. |

### `src/storage.js` — armazenamento tolerante a falhas

| Função | Descrição |
| --- | --- |
| `STORAGE_KEY` | `'fluentia-world.review.state.v1'`. |
| `detectBackend()` | Devolve `localStorage` ou `null`, sem lançar. |
| `createStorage(backend, key?)` | Adaptador `{ key, available, load(), save(valor), clear() }`. `load()` → `{ ok, found, raw, error }`; `save()`/`clear()` → `{ ok, error }`. Nunca lança. |

Um adaptador para a app real só precisa de um objeto com `getItem(chave)` e `setItem(chave, texto)` (e `removeItem` para `clear`).

### `web/controller.js` — controlador da interface (sem DOM)

```js
import { createController } from './web/controller.js';

const controller = createController({
  deck,                    // criado com buildDeck(senses)
  storage,                 // criado com createStorage(backend) — opcional
  now: () => Date.now(),   // relógio injetável (testes)
  newId: () => crypto.randomUUID(), // gerador de ids injetável (testes)
});
```

| Membro | Descrição |
| --- | --- |
| `getView()` | Modelo de vista para renderizar (ver abaixo). |
| `start()` | Inicia sessão na direção preferida. `{ ok, started, reason?, saved }`. |
| `setDirection(direction)` | Muda a direção preferida (só sem sessão ativa). |
| `typeDraft(texto)` | Guarda o rascunho da pergunta em curso. `{ ok, changed, saved }`. |
| `submitAnswer(resposta)` | Submete a resposta (texto; usar `''` para “Não sei”). `{ ok, applied, duplicate, attempt?, correct?, saved }`. |
| `next()` | Avança depois de responder. `{ ok, advanced, finished?, saved, reason? }`. |
| `finish()` | Termina a sessão e volta ao início. |
| `exportData()` | `{ filename, json, payload }`. |
| `importData(texto)` | `{ ok, errors, state?, added?, duplicates?, total?, saved? }`. Nunca lança nem altera o estado se o ficheiro for inválido. |
| `state` (getter) | Estado interno atual (para diagnóstico/testes). |
| `warning` (getter) | Texto de aviso de armazenamento ou `null`. |
| `deck` | Baralho em uso. |

`getView()` devolve:

```js
{
  screen: 'home' | 'question' | 'feedback' | 'summary' | 'missing-card',
  direction: 'all' | 'en-pt' | 'pt-en',
  dueCounts: { all, 'en-pt', 'pt-en' },   // cartões a rever agora, sem sessão
  dueCount, totalCards, mastered, maxStep, warning, flash,
  session: null | {
    id, direction, directionLabel, startedAt, answered, correct, wrong,
    seenKeys, remaining,          // cartões ainda não apresentados (vencidos)
    remainingToAnswer,            // remaining + 1 se a pergunta atual não foi respondida
  },
  question: null | {
    key, senseId, direction, directionLabel, word,
    term, termLang, hint, hintLang, instruction,
  },
  feedback: null | {
    attemptId, correct, response, expected, answerLang, explanation,
    term, termLang, direction, directionLabel,
    master, stepAfter, dueAt, dueLabel,
  },
  draft,                         // texto do rascunho (ecrã 'question')
}
```

Textos de aviso exportados: `WARNING_READ`, `WARNING_CORRUPT`, `WARNING_SAVE`.

---

## Ponto de ligação à app

A integração futura faz-se toda através de `web/controller.js` (ou diretamente de `src/engine.js` + `src/state.js` se a app quiser a sua própria UI). **Nada disso está ligado a nenhuma app neste momento.**

O que a app real tem de fornecer:

1. **Baralho real** — um array de aceções com a forma de `data/demo-deck.json`:
   ```json
   {
     "id": "interest-finance",
     "word": "interest",
     "en": "interest",
     "pt": "juros",
     "sense": { "en": "money paid for borrowing money or earned on savings", "pt": "rendimento do capital ou preço pago por um empréstimo" },
     "explanation": "…",
     "acceptedEn": ["opcional"],
     "acceptedPt": ["opcional"]
   }
   ```
   `id` tem de ser estável e único (`[A-Za-z0-9][A-Za-z0-9_-]*`) e nunca pode ser reutilizado para outra aceção: a chave do cartão é `<id>:<direção>`. A pista (`sense.pt` em EN→PT, `sense.en` em PT→EN) não deve conter a resposta. `explanation` é mostrada depois de cada resposta.

2. **Armazenamento** — passar a `createStorage(...)` um objeto com `getItem`/`setItem`/`removeItem` (por exemplo um adaptador para o armazenamento nativo do dispositivo ou IndexedDB). Se a chave for outra, passar `key` como segundo argumento. A app deve tratar `warning` como aviso visível ao utilizador.

3. **Relógio** — `now` devolve o instante atual; o motor trata tudo em UTC. A apresentação de datas ao utilizador pode ser localizada, mas `dueAt` e `answeredAt` são sempre UTC.

4. **Fluxo** — chamar os métodos do controlador e renderizar `getView()`:
   `start()` → `typeDraft()` a cada alteração do campo → `submitAnswer(texto)` → `next()` → … → `finish()`.
   Para exportar/importar: `exportData()` / `importData(texto)`.

Exemplo mínimo (ilustrativo, não integrado):

```js
const deck = buildDeck(sensesDaApp);
const controller = createController({ deck, storage: createStorage(meuBackend) });

const view = controller.getView();
if (view.screen === 'home') controller.start();
if (controller.getView().screen === 'question') controller.typeDraft(texto);
const resultado = controller.submitAnswer(texto);
if (resultado.ok && !resultado.duplicate) { /* mostrar feedback a partir de controller.getView().feedback */ }
```

O que fica fora do âmbito deste módulo: autenticação, backend, sincronização entre dispositivos, gestão do baralho real, notificações, tradução da interface e publicação.

---

## Testes

```bash
node --test
```

Resultado da última execução do módulo de revisão (21/12/2026, Node v24.22.1): **55 testes, 55 passaram, 0 falharam** (`exit 0`). Com os 25 testes do validador de conteúdos, a suite tinha **80 testes, 80 passaram, 0 falharam**; com o módulo de áudio, a suite completa tem **111 testes, 111 passaram, 0 falharam**.

| Ficheiro | Cobertura |
| --- | --- |
| `tests/engine.test.js` | 24 cartões e chaves estáveis; pistas sem a resposta; **separação de sentidos e direções** (acerto e erro); intervalos 1/3/7/14/30 e manutenção em 30; dias exatos em UTC; **instante exato do vencimento** (`dueAt - 1 ms` vs `dueAt`); **erro e nova tentativa** (10 min, mesma sessão vs sessão nova); **ordenação e desempate** pela chave; filtros de direção e vistos; normalização de respostas; validação de tentativas; progresso pela tentativa mais recente. |
| `tests/state.test.js` | Ordem de escolha e `seenKeys`; sessão ativa única; `NO_CARDS`; **submissão repetida** (mesmo e diferente texto); `continueSession` sem resposta; sessão completa de 12 cartões com erro a regressar aos 10 min; rascunho; `endSession`; ida e volta pelo estado guardado e validação; progresso guardado adulterado é ignorado. |
| `tests/portability.test.js` | Formato e versão na exportação; ida e volta; **JSON inválido** (16 entradas, incluindo versão 2, campos em falta e tipos errados) sem alterar o estado; **validação do ficheiro inteiro** (tentativa inválida no fim rejeita tudo); **importar duas vezes** não duplica; **dois restauros iguais** em estados diferentes convergem; **conflito** fica com a tentativa mais recente por cartão; `mergeAttempts`; `parseImport` nunca lança; sessão/rascunho locais preservados; ficheiros de `tests/fixtures/`. |
| `tests/controller.test.js` | Contador por direção e preferência guardada; mudar direção bloqueado com sessão; pergunta → feedback com explicação e agendamento; resposta errada e regresso aos 10 min; **retoma com resposta por enviar** (mesma pergunta, rascunho reposto, uma tentativa; reenvio depois de atualizar não conta); **duplo toque** em Responder e em Continuar; `NO_CARDS`; **armazenamento indisponível** (leitura e escrita a lançar) com aviso e revisão a continuar; falha de escrita a meio com recuperação; dados corrompidos ou de versão desconhecida; exportar/importar na interface com conflito e sessão preservada; JSON inválido na interface; tentativa importada da pergunta em curso. |

### O que foi executado

- `node --test` — 55/55, exit 0.
- `node tools/serve.js` + pedidos HTTP: `/`, `/web/app.js` e `/data/demo-deck.json` deram 200; tentativa de travessia de caminho (`..%2f..%2fetc/passwd`) deu 403.
- Verificação real no browser (Chrome do ambiente, viewport de secretária, servido pelo túnel HTTPS do ambiente):
  - ecrã inicial com 24 cartões (Mista 24, EN → PT 12, PT → EN 12) e 0 dominados;
  - escolha de EN → PT: contador passou a 12, rádio manteve o foco e a preferência ficou no `localStorage`;
  - “Começar revisão” → pergunta `bank` com pista, campo focado e “12 cartões a rever”;
  - escrever “ban”, **atualizar a página**: mesma pergunta, rascunho “ban”, 0 tentativas;
  - Enter → feedback “Ainda não.”, resposta certa “banco”, explicação, aviso dos 10 minutos, foco em “Continuar”;
  - **atualizar a página no feedback**: mesmo feedback, 1 tentativa, mesmo `attemptId`;
  - “Continuar” → pergunta seguinte; “  Margem! ” + Enter → “Certo!”, “Próxima revisão dentro de 1 dia”, `step: 1`;
  - falha de gravação simulada (substituir `Storage.prototype.setItem` por uma função que lança `QuotaExceededError`): aviso “Não foi possível guardar neste dispositivo…” visível, revisão a continuar; depois de repor `setItem` e avançar, o aviso desapareceu e o armazenamento passou a ter as 3 tentativas (incluindo a que falhou);
  - “Exportar progresso” descarregou `fluentia-world-progresso-….json` com 4 tentativas (guardado em `docs/exemplo-backup.json`);
  - importar `tests/fixtures/backup-versao-2.json` → “Importação recusada. Os dados atuais não foram alterados.” com o erro da versão 2; estado e armazenamento iguais;
  - importar `tests/fixtures/backup-com-conflito.json` → “2 tentativas novas, 0 já existentes. Total: 6”; contadores passaram a Mista 18, EN → PT 7, PT → EN 11; segunda importação do mesmo ficheiro → “0 tentativas novas, 2 já existentes. Total: 6”, sem ids duplicados;
  - service worker registado no âmbito da raiz, a controlar a página; depois de renomear a cache para `v2`, a atualização do service worker ativou-se, apagou a cache `v1` e ficou com a cache `fluentia-world-v2` de 12 recursos.
- Capturas em `docs/`: [`captura-inicio.png`](docs/captura-inicio.png), [`captura-pergunta.png`](docs/captura-pergunta.png), [`captura-resposta.png`](docs/captura-resposta.png).

### O que ficou por testar

- **Android físico** (Chrome Android, teclado virtual, toque real) e instalação como app.
- **Leitor de ecrã** (TalkBack, VoiceOver) e auditoria de acessibilidade automática.
- **Offline real**: desligar o servidor ou pôr o dispositivo em modo avião e reabrir a app (o registo, a cache `v2` com 12 recursos e a atualização `v1` → `v2` foram observados, mas não se testou o carregamento sem rede).
- **Outros browsers** (Firefox, Safari; o CSS usa `:has` para o estado dos rádios).
- **Várias abas em simultâneo** — não é suportado; a última gravação prevalece.
- **Ficheiros muito grandes** ou com milhares de tentativas (não há limite artificial, mas o desempenho não foi medido).
- **Relógio do dispositivo** a mudar (o agendamento é em UTC, por isso não depende do fuso nem do horário de verão local; só os testes unitários cobrem a mudança de hora).
- **Integração real na app Fluentia** — não foi feita, por instrução.

---

## Decisões e limites

- **Cartões novos no fim da fila**: cartões com prazo real vêm primeiro, por prazo; os novos não têm prazo e são ordenados pela chave. Na primeira sessão (tudo novo) a ordem é a das chaves.
- **Empate de tentativas do mesmo cartão** (mesmo `answeredAt`): desempate pelo `id` (lexicográfico), para o resultado ser determinístico.
- **Ids de tentativa**: gerados quando a pergunta é apresentada (`crypto.randomUUID()` no browser; injetável nos testes). Um `attemptId` nunca é reutilizado dentro do mesmo estado.
- **Rascunho**: guardado a cada alteração do campo (máx. 5000 caracteres); não é exportado.
- **Sessão local**: a importação nunca substitui a sessão, o rascunho ou as preferências locais.
- **Interface sem framework**: HTML, CSS e JavaScript nativos; nenhuma dependência, nenhum passo de compilação.
- **Dados da demonstração**: todos os textos e exemplos são fictícios e servem apenas para demonstrar a separação de aceções.
