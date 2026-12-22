# FLUENTIA WORLD — Áudio offline que não bloqueia a aprendizagem

Módulo autónomo de reprodução de áudio local para exercícios de audição. Toca gravações incluídas na aplicação **sem internet** e recupera **sem penalizar o jogador** quando uma gravação falha.

- **Não está integrado na aplicação atual** e não foi compilado nem publicado nenhum APK.
- **Sem dependências, sem serviços externos, sem voz de sistema e sem downloads automáticos.** O único pedido de áudio é ao ficheiro local indicado no catálogo; quando uma falha de reprodução precisa de ser classificada, o adaptador faz uma leitura `GET` do mesmo URL local para distinguir «em falta» de «ilegível».
- Todos os dados e sons desta entrega são **fictícios**: os três sons são sinais sintéticos de teste, não são gravações de voz nem conteúdo linguístico.
- Documento escrito em PT-PT. Os caminhos são relativos à raiz do repositório.

---

## 1. Ficheiros entregues

| Caminho | Função |
| --- | --- |
| `src/audio/errors.js` | Códigos e mensagens PT-PT; `createAudioError`, `normalizePlaybackFailure`. |
| `src/audio/catalog.js` | Validação e leitura do catálogo local (`validateCatalog`, `createCatalog`, `loadCatalog`, `createEmptyCatalog`). |
| `src/audio/player.js` | Leitor sem DOM (`createAudioPlayer`): `setQuestion`, `play`, `stop`, `getState`, `subscribe`. Não conhece pontuação. |
| `src/audio/web-backend.js` | Adaptador `HTMLAudioElement` (`createWebAudioBackend`): um elemento por tentativa, `preload='none'`, classificação de falhas e limpeza. |
| `audio/catalog.json` | Catálogo da demonstração com três sons locais. |
| `audio/sounds/tone-high.wav` | Sinal sintético: um sinal agudo (700 ms, 30 916 bytes). |
| `audio/sounds/tone-two-low.wav` | Sinal sintético: dois sinais graves (720 ms, 31 798 bytes). |
| `audio/sounds/tone-three-rising.wav` | Sinal sintético: três sinais crescentes (960 ms, 42 384 bytes). |
| `audio/index.html`, `audio/styles.css`, `audio/demo.js` | Interface web para telemóvel. |
| `audio/demo-controller.js` | Controlador sem DOM da demonstração: perguntas, tentativas, acertos, saltos e pontos **só da demo**. |
| `audio/sw.js` | Service worker próprio da demo (scope `./`, cache `fluentia-audio-demo-v3`, 14 recursos). |
| `tools/audio-serve.js` | Servidor estático mínimo da demo (porta 3007 por omissão; MIME `audio/wav`). |
| `tools/build-audio-sounds.js` | Gera localmente os três WAVs sintéticos (não descarrega nada). |
| `tests/audio-*.test.js`, `tests/helpers/audio-fixtures.js` | 31 testes de áudio com `node --test`. |
| `docs/captura-audio-demo.png` | Demonstração em viewport de telemóvel (390 × 844). |
| `docs/captura-audio-erro-ficheiro-em-falta.png` | Estado de erro «Ficheiro de áudio em falta». |
| `docs/captura-audio-erro-ilegivel.png` | Estado de erro «Áudio ilegível». |
| `docs/captura-audio-erro-bloqueado.png` | Estado de erro «Reprodução bloqueada». |

---

## 2. Arrancar a demonstração

Requisito: Node.js 20 ou mais recente (executado em Node v24.22.1). Não é preciso `npm install`.

```bash
node tools/audio-serve.js        # http://localhost:3007/audio/  (npm run audio:serve)
node tools/build-audio-sounds.js # regenera os 3 WAVs sintéticos (npm run audio:sounds)
node --test                      # 111 testes: 31 de áudio + 80 dos módulos anteriores
```

`tools/audio-serve.js` aceita `PORT` (3007 por omissão) e `HOST` (`0.0.0.0` por omissão). Serve a raiz do repositório (a demo precisa de `../src/audio/*.js` e `../icons/icon.svg`), com `audio/wav`, `audio/mpeg`, `audio/mp4` e `audio/ogg` nos tipos MIME. É independente de `tools/serve.js` (app de revisão, porta 3006); não foi alterado.

> **Service worker e HTTPS:** `audio/sw.js` só regista em `localhost` ou HTTPS. Em HTTP simples na rede local (por exemplo `http://192.168.x.x:3007/audio/`), o áudio local toca com a página aberta, mas o badge fica `Offline: indisponível` e recarregar sem rede não funciona. Nesse caso, use um túnel HTTPS ou `http://localhost` com `adb reverse tcp:3007 tcp:3007`.

O service worker da demo tem scope `/audio/` e cache próprio. Não usa nem apaga as caches da app de revisão (`fluentia-world-*`). Ao alterar ficheiros estáticos ou o catálogo, **mude `CACHE_NAME` em `audio/sw.js`** para os clientes receberem a versão nova.

### Ecrã e comportamento

- **Ouvir** inicia a gravação por toque, dentro do gesto do utilizador. O botão fica desativado enquanto prepara/toca.
- As **opções de resposta** só são ativadas depois de o áudio começar a tocar (`hasPlayed`). Sem áudio nunca contam como tentativa.
- **Tentar novamente** (o mesmo botão depois de um erro) repete a gravação e não mexe em tentativas nem pontos.
- **Saltar pergunta** avança sem resposta, sem gastar tentativa, sem perder pontos e sem contar como acerto. Funciona antes, durante ou depois de uma falha de áudio.
- **Toques rápidos** em «Ouvir» (ou avançar depressa) são ignorados enquanto prepara/toca: há no máximo uma reprodução ativa e não se formam filas.
- **Mudar de pergunta** (saltar, responder, próxima, recomeçar) para imediatamente o áudio anterior e ignora eventos/promessas atrasados.
- **Resumo:** tentativas, acertos, saltos e pontos. Os 10 pontos por resposta certa existem **só na demo** para provar que falhas de áudio, repetições e saltos não penalizam.

---

## 3. Leitor, catálogo e erros

### Catálogo local (`audio/catalog.json`)

```json
{
  "format": "fluentia-world.audio-catalog",
  "formatVersion": 1,
  "catalogId": "demo-audio-3",
  "recordings": [
    {
      "id": "demo-tone-high",
      "file": "sounds/tone-high.wav",
      "mime": "audio/wav",
      "title": "Sinal curto agudo",
      "durationMs": 700
    }
  ]
}
```

- `id`: único, estável, `[A-Za-z0-9][A-Za-z0-9._-]*`. É o valor de `recordingId` de cada pergunta.
- `file`: caminho **local e relativo** à pasta do catálogo. A validação rejeita URLs externas (`https://`, `http://`, `//`, `blob:`, `data:`, `file:`), caminhos absolutos, `..`, `\` e segmentos vazios.
- `mime`, `title`, `durationMs` são opcionais (se existirem, têm de ser válidos; `durationMs` positivo).
- A demo resolve `file` contra a pasta do catálogo (`audio/`), ficando `sounds/tone-high.wav` em `…/audio/sounds/tone-high.wav`.
- `loadCatalog(url, { baseUrl, fetchImpl })` nunca lança: devolve `{ ok, catalog, errors }`; se falhar, devolve um catálogo vazio e a demo mostra um aviso, continuando com erros seguros por pergunta.

### Estados e API do leitor (`createAudioPlayer({ catalog, backend })`)

| Estado | Significado |
| --- | --- |
| `empty` | Sem pergunta definida. |
| `ready` | Gravação encontrada no catálogo; ainda não tocou. |
| `starting` | Reprodução pedida; à espera do backend. Ainda não conta como tocada. |
| `playing` | O áudio começou a tocar (`hasPlayed: true`). |
| `ended` | Terminou naturalmente ou foi parado depois de ter tocado. Pode repetir. |
| `error` | Falha classificada em `error`; `hasPlayed` diz se já tinha tocado antes nesta pergunta. |

| Membro | Descrição |
| --- | --- |
| `setQuestion(question \| null)` | Define `{ id, recordingId }`. Para o áudio anterior, procura no catálogo e **nunca toca sozinho**. `null` sai do exercício. |
| `play()` | Pede reprodução. Devolve já `{ accepted, duplicate, reason?, state }`. Toques repetidos em `starting`/`playing` devolvem `duplicate: true` e não chamam o backend. |
| `stop()` | Para o áudio atual sem mudar de pergunta nem contar erro/resposta. |
| `getState()` | Fotografia imutável (cópia): `status, question, recording, hasPlayed, error, isBusy, isPlaying, canPlay, canSkip, canRetry`. |
| `subscribe(fn)` | Recebe cada nova fotografia; devolve função para cancelar. |

`hasPlayed` passa a `true` quando a reprodução **chega a começar** e não volta a `false` enquanto a mesma pergunta estiver aberta. Por isso, se o áudio já tocou uma vez e uma repetição falhar, as opções continuam disponíveis (o jogador já ouviu) e pode responder ou saltar; numa pergunta em que o áudio **nunca** tocou, as opções ficam bloqueadas.

O backend é injetável. O contrato usado pelo leitor é: `setEventHandler(fn)`, `load(recording, loadId)`, `play(loadId)` → `Promise<{ ok: true } | { ok: false, aborted?: true, error?: { code } }>`, `stop()`. O núcleo usa um `sequence`/`loadId` por tentativa para invalidar promessas e eventos antigos.

### Códigos de erro

Todos os erros têm `{ code, title, message, canRetry, canSkip: true, penalty: 'none', … }`.

| Código | Situação | Como é detetado | Mensagem (resumo) |
| --- | --- | --- | --- |
| `RECORDING_NOT_IN_CATALOG` | `recordingId` não existe no catálogo. | Procura no catálogo, sem tocar nem pedir ficheiro. | «A gravação «…» não está no catálogo local…» — saltar sem penalização. |
| `AUDIO_FILE_MISSING` | O catálogo tem a entrada, mas o ficheiro local não existe ou está indisponível (ex.: offline sem cópia). | `HTMLAudioElement.play()` falha e a leitura local (`GET` ao mesmo URL) responde não-2xx ou falha a rede. | «O ficheiro local «…» da gravação «…» não foi encontrado. Pode repetir ou saltar…» |
| `AUDIO_UNREADABLE` | O ficheiro existe mas não é possível lê-lo como áudio. | `play()`/evento `error` falha e a leitura local responde 2xx. | «O ficheiro local «…» … existe, mas não foi possível lê-lo como áudio. Pode repetir ou saltar…» |
| `PLAYBACK_BLOCKED` | O browser bloqueou a reprodução (política de autoplay). | `NotAllowedError` em `play()`; não sonda o ficheiro. | «O browser bloqueou a reprodução do áudio. Toque em «Ouvir» novamente… também pode saltar…» |
| `PLAYBACK_FAILED` | Falha residual não classificada. | Reserva. | Mensagem genérica com repetir/saltar. |

O adaptador web usa **um único elemento por tentativa**, com `preload = 'none'`; em `load` não há pedidos de rede nem reprodução. Antes de carregar outra tentativa ou outra pergunta, para e limpa o elemento anterior (remove listeners, `pause()`, remove `src`). Depois de um erro classificado, o elemento falhado também é parado e limpo. Assim não fica áudio pendente nem duas gravações a tocar.

---

## 4. Trocar os sons de teste por gravações autorizadas

Os três WAV atuais são apenas sinais para testar o leitor. Só inclua gravações com autorização/licença adequada; a responsabilidade de direitos é de quem substitui os ficheiros.

1. **Escolher os ficheiros.** Use formatos suportados pelo browser alvo (WAV PCM, MP3, M4A/AAC, OGG). Para máxima compatibilidade, WAV PCM ou MP3. Mantenha os ficheiros pequenos (a demo atual tem 30–42 KB por som).
2. **Colocar os ficheiros localmente.** Copie-os para `audio/sounds/` (ou subpasta equivalente). Não use URLs, CDNs nem caminhos fora da pasta da aplicação.
3. **Atualizar `audio/catalog.json`.** Para cada gravação, defina `id` único e estável (é o `recordingId`), `file` relativo à pasta do catálogo, `mime` correto (`audio/wav`, `audio/mpeg`, `audio/mp4`, `audio/ogg`), `title` e `durationMs` real. Pode manter os mesmos IDs (`demo-tone-high`, etc.) para não mexer nas perguntas da demo, ou atualizar `DEMO_QUESTIONS` em `audio/demo-controller.js` se mudar os IDs.
4. **Atualizar o service worker.** Em `audio/sw.js`, troque os caminhos em `ASSETS` se os nomes dos ficheiros mudaram e **aumente `CACHE_NAME`** (ex.: `fluentia-audio-demo-v4`). Sem isso, clientes com a cache antiga continuam a receber os sons antigos. Se outro service worker da app já cobrir a pasta, junte os sons e o catálogo à lista de precache desse worker em vez de registar `audio/sw.js`.
5. **Validar e testar.** `node --test` verifica o catálogo e os WAVs existentes (cabeçalho e duração coerente com `durationMs`); `tests/audio-assets.test.js` percorre as entradas do catálogo. Se substituir os WAVs por outro formato, o teste continua a validar a existência dos ficheiros e o catálogo. Teste sempre no browser alvo: alguns Androids/browsers não descodificam todos os formatos.
6. **Ouvir no dispositivo.** Confirme volume, inteligibilidade, duração e que o fim natural ativa «Ouvir novamente» e as respostas.

Para regenerar os três sons sintéticos originais: `node tools/build-audio-sounds.js` (escreve apenas em `audio/sounds/`, sem rede).

---

## 5. Ligar ao exercício de audição existente sem alterar a pontuação

**Regra de ouro:** o módulo de áudio não calcula nem altera pontuação, tentativas, respostas ou acertos. Não há nenhum hook de pontuação em `src/audio/`. A pontuação do exercício existente (fórmula, pontos por acerto, tentativas, armazenamento, envio ao backend) fica **exatamente onde está e como está**.

O controlador `audio/demo-controller.js` e os 10 pontos por acerto são **só da demonstração**; não os importe no exercício existente.

### Passos de ligação

1. **Copiar o módulo e os ficheiros locais.** Leve `src/audio/` (ou importe esses quatro módulos ES) e uma pasta local com `catalog.json` + sons. Ajuste `baseUrl` para a pasta do catálogo.
2. **Dar um `recordingId` a cada pergunta de audição.** Acrescente o campo aos dados das perguntas existentes, mapeando para `id` do catálogo. Não altere o ID da pergunta, as opções, a resposta certa nem os pontos.
3. **Carregar o catálogo e criar o leitor** uma vez por exercício:

   ```js
   import { loadCatalog } from './src/audio/catalog.js';
   import { createAudioPlayer } from './src/audio/player.js';
   import { createWebAudioBackend } from './src/audio/web-backend.js';

   const baseUrl = new URL('./audio/', document.baseURI).href;
   const loaded = await loadCatalog(new URL('catalog.json', baseUrl).href, { baseUrl });
   // Se !loaded.ok, mostre um aviso; loaded.catalog fica vazio e cada pergunta
   // terá RECORDING_NOT_IN_CATALOG (erro seguro, com salto).
   const player = createAudioPlayer({
     catalog: loaded.catalog,
     backend: createWebAudioBackend(),
   });
   ```

4. **Ao mostrar uma pergunta**, entregue apenas `{ id, recordingId }` ao leitor. `setQuestion` para o áudio anterior e **não toca nada sozinho**:

   ```js
   let perguntaAtual = null;
   function mostrarPergunta(pergunta) {
     perguntaAtual = pergunta;                 // mesmo objeto de pergunta do exercício
     player.setQuestion({ id: pergunta.id, recordingId: pergunta.recordingId });
     // A partir daqui, renderize o botão de áudio a partir de player.subscribe(...).
   }
   ```

5. **Ligar «Ouvir» diretamente ao toque.** O clique deve chamar `player.play()` de forma síncrona (sem `await` antes), para o browser reconhecer o gesto do utilizador:

   ```js
   botaoOuvir.addEventListener('click', () => {
     player.play(); // repetir/tentar novamente = mesmo botão; toques repetidos são ignorados
   });
   ```

   Rótulos/estados sugeridos a partir da fotografia do leitor: `ready` → «Ouvir»; `starting` → «A preparar…» (desativado); `playing` → «A tocar…» (desativado); `ended` → «Ouvir novamente»; `error` → «Tentar novamente» se `canPlay`, senão desativado. Nunca chame `play()` automaticamente ao mostrar a pergunta.

6. **Bloquear apenas as respostas até o áudio começar.** Use `estado.hasPlayed` (não o estado `playing` nem o fim da gravação):

   ```js
   player.subscribe((estado) => {
     renderizarBotaoOuvir(estado);
     atualizarMensagemErro(estado.error);       // título + mensagem + saída segura
     permitirResposta(estado.hasPlayed);        // só apresentação; pontuação intacta
   });
   ```

   `permitirResposta(false)` deve desativar/ocultar o envio de resposta daquela pergunta, sem alterar os dados da pergunta nem a função que calcula pontos.

7. **Ligar «Saltar» ao avanço sem resposta.** Enquanto o áudio não tiver tocado (ou em qualquer falha de áudio), o jogador tem de poder saltar sem gastar tentativa, sem perder pontos e sem ficar preso. O salto **não pode** chamar o manipulador de resposta nem o cálculo de pontuação e **nunca** conta como acerto:

   ```js
   botaoSaltar.addEventListener('click', () => {
     if (!player.getState().canSkip) return;
     player.setQuestion(null);       // para o áudio atual e ignora eventos antigos
     avancarSemResposta(perguntaAtual); // navegação existente: próxima pergunta, sem registar resposta/tentativa/pontos
   });
   ```

   `avancarSemResposta` é o caminho de navegação do exercício que **não** submete resposta. Não altere a fórmula de pontuação: apenas não passe pelo cálculo quando o salto é feito. Se o exercício existente não tiver um caminho de avanço sem resposta, separe a navegação do registo de resposta (mover para a pergunta seguinte sem chamar a função de resposta/pontuação).

8. **Responder, avançar, voltar ou sair.** O envio de resposta continua a ser o código existente e **não** é chamado pelo leitor. Ao responder, ao avançar/voltar ou ao sair do exercício, pare o áudio antes de mudar de ecrã:

   ```js
   function aposRespostaOuNavegacao(proximaPergunta /* ou null */) {
     if (proximaPergunta) mostrarPergunta(proximaPergunta); // setQuestion já para o áudio anterior
     else player.setQuestion(null);
   }
   ```

   `player.getState().isBusy` pode ser usado para bloquear só o botão «Ouvir»; não bloqueie a navegação nem o salto por causa do áudio.

9. **Erros e acessibilidade.** Mostre `estado.error.title` e `estado.error.message` numa região com `role="alert"`; mantenha «Tentar novamente» (se `canRetry`/`canPlay`) e «Saltar pergunta» sempre disponíveis. Para `RECORDING_NOT_IN_CATALOG` (`canRetry: false`, `canPlay: false`), desative «Ouvir» e destaque o salto. **Nunca** use `speechSynthesis`/voz de sistema como substituto silencioso nem tente descarregar outra gravação.

10. **Offline.** Os sons e o catálogo têm de fazer parte da cache offline da app (no service worker existente, se houver). O servidor que servir a app deve responder `audio/wav`/`audio/mpeg`/`audio/mp4`/`audio/ogg` corretos; o `tools/audio-serve.js` já o faz para a demo. Em `preload='none'`, o áudio só é pedido depois do toque; cacheie os ficheiros no install do service worker para estarem disponíveis em modo avião.

### O que **não** muda no exercício existente

| Componente | Efeito do módulo de áudio |
| --- | --- |
| Perguntas, opções, resposta certa | Nenhum. O módulo só recebe `{ id, recordingId }`. |
| Fórmula de pontuação, pontos por acerto, bónus, streak | Nenhum. `src/audio/` não tem funções de pontuação. |
| Tentativas, histórico, armazenamento, envio ao backend | Nenhum. `saltar`/`play`/`stop` não escrevem nesses dados. |
| Submissão de resposta | Continua a ser chamada só pelo botão de resposta do exercício, e só depois de `hasPlayed`. |
| Navegação/salto | O salto usa o avanço sem resposta; não chama a submissão de resposta nem conta acerto. |
| Serviço externo, voz de sistema, download automático | Proibido e ausente; o catálogo rejeita URLs externas. |

### Testes que provam o contrato de não interferência

- `tests/audio-player.test.js`: toques rápidos, mudança de pergunta durante preparação/reprodução, eventos atrasados, erros distintos, repetição, Snapshots.
- `tests/audio-web-backend.test.js`: um elemento por tentativa, distinção 404/rede em baixo vs ficheiro ilegível vs `NotAllowedError`, limpeza após erro/stop, eventos antigos ignorados.
- `tests/audio-demo-controller.test.js`: sem áudio, responder é recusado (`AUDIO_NOT_STARTED`); repetir e saltar não gastam tentativa nem pontos; saltar não conta como acerto; falha bloqueada/ilegível/em falta; salto durante reprodução para o áudio; resumo 0/0/3 saltos; resposta certa/errada só depois de tocar.
- `tests/audio-catalog.test.js`: catálogo válido, rejeição de URLs externas/caminhos inválidos/IDs duplicados/versão errada, leitura segura.
- `tests/audio-assets.test.js`: catálogo da demo válido, ficheiros presentes, cabeçalho WAV e duração coerente.

---

## 6. Verificação executada

Data: 21/12/2026. Node v24.22.1. Browser: Chrome do ambiente, através do túnel HTTPS, com service worker real.

### Testes automáticos

```text
node --test
tests 111
pass 111
fail 0
```

- 80 testes dos módulos anteriores continuam a passar.
- 31 testes novos de áudio (12 leitor, 4 catálogo, 7 adaptador web, 7 controlador da demo, 1 de ativos).

### Verificação HTTP (`tools/audio-serve.js`)

- `/audio/` → `200 text/html`; `/audio/catalog.json` → `200 application/json`; `/audio/sw.js` → `200 text/javascript`.
- `/audio/sounds/tone-high.wav` → `200 audio/wav` (30 916 bytes).
- Som inexistente → `404`; `POST /audio/` → `405`.

### Verificação no browser (online)

- A página carregou com o service worker de scope `/audio/` a controlar; cache `fluentia-audio-demo-v3` com **14 recursos** (HTML, CSS, JS da demo, `catalog.json`, 3 WAV, 4 módulos de `src/audio/`, ícone) e badge **«Offline pronto»**.
- Os três sons tocaram e chegaram a «Áudio terminado.»; o elemento `tone-high.wav` reportou `duration: 0.7`, `currentTime: 0.7`, `ended: true`.
- Repetir depois de terminar criou um novo elemento e o anterior ficou parado e sem `src`.
- Três cliques síncronos em «Ouvir» resultaram numa única chamada `play()` e num único elemento ativo.
- Responder certo à pergunta 1: feedback «Certo! +10 pontos», 1 tentativa, 1 acerto, 10 pontos; opções bloqueadas, opção certa marcada.
- Avançar para a pergunta 2: «Pronto para ouvir.», opções bloqueadas, contadores mantidos.
- Saltar durante a reprodução da pergunta 2: o elemento anterior ficou em `pause`, zero elementos ativos, pergunta 3 pronta, contadores `tentativas 1 / acertos 1 / saltos 1 / pontos 10`.
- Responder errado durante a reprodução da pergunta 3: áudio parado, feedback «Ainda não.» com a resposta certa e explicação, opção errada marcada `✕`, certa `✓`; resumo com `tentativas 2 / acertos 1 / saltos 1 / pontos 10`.
- Segunda ronda: os três sons ouvidos até ao fim e três respostas certas → resumo `3 / 3 / 0 / 30`; «Recomeçar demonstração» repôs `0 / 0 / 0 / 0` e o primeiro som pronto.

### Verificação com a rede desligada (emulação do browser)

A rede foi desligada no contexto do browser (`context.setOffline(true)`), não apenas com `navigator.onLine`:

- Um pedido a um caminho local fora da cache respondeu `503` com o texto do service worker: `Sem rede e sem cópia local deste ficheiro.`
- **Recarregar a página sem rede** funcionou a partir da cache; badge «Offline pronto», pergunta 1 pronta e `catalog.json` servido da cache.
- **Ouvir sem rede:** `tone-high.wav` tocou a partir da cache (`duration 0.7`, `currentTime 0.7`, `ended: true`), ativou as opções e chegou a «Áudio terminado.».
- **Ficheiro em falta offline:** removida a entrada `tone-high.wav` da cache; «Tentar novamente»/«Ouvir» deu título **«Ficheiro de áudio em falta»** e a mensagem própria; nova tentativa continuou em erro; contadores `0 tentativas / 0 pontos`; «Saltar pergunta» passou à pergunta 2 com `saltos 1` e os restantes contadores a zero; zero elementos ativos.
- **Áudio ilegível offline:** substituída a resposta em cache de `tone-two-low.wav` por texto com `Content-Type: audio/wav`; deu título **«Áudio ilegível»** (diferente de «em falta»); o elemento falhado foi parado e limpo; contadores inalterados; salto para a pergunta 3 com `saltos 2`.
- **Reprodução bloqueada:** simulado `NotAllowedError` em `HTMLMediaElement.prototype.play`; deu título **«Reprodução bloqueada»**, sem leitura de confirmação ao som (`fetchLog` vazio para sons) e com saída segura; salto para o resumo final `tentativas 0 / acertos 0 / saltos 3 / pontos 0`.
- Capturas dos estados de erro em `docs/captura-audio-erro-*.png`; captura da demo em viewport 390 × 844 em `docs/captura-audio-demo.png`.

**Nota:** a emulação de rede desligada no Chrome do ambiente **não é** um teste em Android físico nem em modo avião real. O áudio do Chrome headless foi verificado por `currentTime`, `ended` e eventos do elemento; não houve verificação de som audível num altifalante físico.

![Demonstração de audição offline em viewport de telemóvel](captura-audio-demo.png)

![Erro de áudio ilegível com saída segura](captura-audio-erro-ilegivel.png)

### O que ficou por testar

- **Android físico** (Chrome Android, toque real, altifalante, bloqueio de ecrã, interrupções) e **modo avião real**. Não foi testado nem declarado concluído.
- Service worker em Android por HTTP simples na rede local (não regista; precisa de HTTPS ou `localhost`).
- Outros browsers (Firefox, Safari, Samsung Internet, WebViews) e suporte a cada formato de áudio.
- Leitor de ecrã (TalkBack/VoiceOver) e auditoria de acessibilidade automática.
- Volume, inteligibilidade e qualidade subjetiva dos tons sintéticos em altifalantes de telemóvel.
- Gravações reais, respetivos direitos e adequação pedagógica.
- Integração real no exercício de audição da app Fluentia (documentada acima, não executada).
- Comportamento com várias abas abertas, chamadas telefónicas ou outras apps a interromper o áudio.

---

## Lista para validar em modo avião

1. No telemóvel Android, abrir a demo **uma vez com rede** por HTTPS (ou `http://localhost` com `adb reverse`) e esperar pelo badge **«Offline pronto»**.
2. Ativar o **modo avião** (Wi-Fi e dados móveis desligados) e **recarregar a página**; confirmar que abre a pergunta 1 e o badge continua «Offline pronto».
3. Tocar em **«Ouvir»** nas três perguntas: confirmar que os três sinais são audíveis, que o botão passa por «A tocar…» → «Ouvir novamente» e que as opções só ativam depois de o som começar; responder certo e errado.
4. Tocar duas vezes depressa em «Ouvir» (uma só reprodução) e tocar em **«Saltar pergunta» durante a reprodução** (o som para, avança, `saltos` sobe e `tentativas`/`pontos` não mudam).
5. Numa cópia de teste, provocar uma falha (por exemplo, remover um som antes de a cache ser criada ou apagar essa entrada da cache): confirmar a mensagem própria, «Tentar novamente» e o salto sem penalização.
