# Design Spec — Nós (`nos.tccodes.com.br`)

**Data:** 2026-12-28  
**Autores:** Thiago & Antigravity  
**Status:** Pronto para aprovação do usuário (Builder Check concluído)

---

## 1. Intenção e Propósito ("O Porquê")

Criar um espaço digital romântico, minimalista e autoral para **Thiago e Nathaly**, hospedado em `https://nos.tccodes.com.br` na VPS própria com Docker e Traefik.

O aplicativo cumpre dois papéis complementares no mesmo domínio:
1. **Vitrine Pública Romântica:** qualquer visitante sem login visualiza apenas o que Thiago ou Nathaly explicitamente marcarem como público — posts do feed, marcos da linha do tempo e contadores românticos configuráveis (ex.: dias amando, dias de saudade) — podendo curtir os posts públicos.
2. **Espaço Privado do Casal (App Diário):** atrás de um login exclusivo dos dois (sem cadastro público, com redefinição de senha estritamente via servidor), libera o app completo pensado primeiro para o **iPhone 17 Pro** (PWA em tela cheia com Web Push + sensor silencioso de GPS via OwnTracks): feed privado, linha do tempo completa, avatares com fotos e molduras personalizáveis, chat interno com fotos, notificações prontas e customizadas, localização em tempo real com avisos de chegada/saída, lista de ideias (dates, lugares para comer, presentes com modo secreto, sorteador e gerador via Gemini), SAC formal do casal com bot de triagem e área de pontos de melhoria com resposta assistida por IA, metas do casal e agenda integrada ao Google Agenda.

---

## 2. Objetivos, Não-Objetivos e Anti-Objetivos

### Objetivos
- Entregar experiência visual **romântica minimalista** na direção escolhida **Neon Suave (OLED iOS-Native)**: preto OLED, rosa vibrante como protagonista e contrastes funcionais em azul celeste e verde esmeralda, utilizando as referências de qualidade visual indicadas (`impeccable`, `ui-ux-pro-max`, `logo-design-skill`, `hallmark`).
- Funcionar de forma fluida no **iPhone 17 Pro** como PWA instalado na Tela de Início (modo standalone, `safe-area-inset`, Web Push notifications nativas do iOS 16.4+) combinado com **OwnTracks** para GPS em segundo plano e alertas automáticos de entrada/saída de locais salvos sem custo de conta Apple Developer.
- Garantir isolamento rígido de privacidade entre conteúdo público, conteúdo privado do casal e conteúdo **secreto individual** (Modo Secreto de presentes).
- Empacotar tudo de forma enxuta para a VPS com **Docker + Traefik** (2 containers: `app` + `postgres`) e fornecer documentação completa (`DEPLOY.md`) desenhada para execução confiável por um agente na VPS.
- Estruturar a API REST de maneira limpa para permitir no futuro widgets na tela inicial do iPhone (ex.: via Scriptable ou wrapper nativo) sem retrabalho no backend.

### Não-Objetivos (v1)
- Suporte a múltiplos casais, cadastro público ou recuperação de senha por e-mail.
- Comentários ou livro de visitas na área pública (visitantes apenas visualizam itens públicos e curtem posts públicos).
- App nativo iOS (`.ipa`/TestFlight/App Store) ou widgets nativos via WidgetKit nesta primeira versão.
- Scraping ou integração não-oficial com o Apple Buscar (Find My).
- Criptografia ponta-a-ponta (E2EE) no chat (o servidor próprio via HTTPS autenticado atende ao modelo de confiança e permite busca, compressão de fotos e histórico).

### Anti-Objetivos (o que faria o projeto falhar mesmo funcionando tecnicamente)
- Parecer um painel administrativo genérico de IA em vez de um app intimista, rápido e com cara de iOS nativo.
- Vazar fotos privadas, localização, chamados do SAC ou **ideias secretas de presente** para visitantes não autenticados ou para o parceiro errado.
- Disparar alertas falsos de chegada/saída no mapa por oscilação normal de GPS (falta de histerese/cooldown).
- Exigir passos manuais obscuros para subir na VPS ou falhar silenciosamente no Safari do iPhone.

---

## 3. Restrições Técnicas e Operacionais

- **Domínio:** `nos.tccodes.com.br` (definido porque DNS e certificados SSL/Let's Encrypt não permitem o caractere `+` originalmente pensado em `thiago+nathaly.tccodes.com.br`).
- **Infraestrutura da VPS:** Linux com Docker, Docker Compose e **Traefik** já em operação como reverse proxy com TLS automático.
- **Dispositivos do casal:**
  - **Nathaly — iPhone 17 Pro:** PWA adicionado à Tela de Início (modo `standalone`, `safe-area-inset`, Web Push iOS 16.4+) + app gratuito **OwnTracks** (App Store) em modo HTTP econômico com regiões nativas.
  - **Thiago — Samsung Galaxy linha S (Android):** mesmo PWA instalável via Chrome/Samsung Internet ou empacotado em **PWAPK / TWA** (manifesto completo com ícones `maskable`, `shortcuts` e suporte opcional a `/.well-known/assetlinks.json` via env para remoção da barra de URL) + app gratuito **OwnTracks** (Google Play) usando exatamente o mesmo protocolo HTTP e `.otrc`, apenas com a otimização de bateria do OwnTracks definida como "Sem restrições" no Android.
- **Credenciais externas (via `.env`, nunca versionadas):**
  - `GEMINI_API_KEY` (Google Gemini API)
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (OAuth 2.0 do Google Calendar)
  - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (Web Push, com script gerador no projeto)
  - `OWNTRACKS_TOKEN_THIAGO`, `OWNTRACKS_TOKEN_NATHALY` (tokens secretos individuais de envio de GPS)
  - `SESSION_SECRET`, `ENCRYPTION_KEY` (cifragem dos tokens OAuth do Google em repouso no banco), `POSTGRES_PASSWORD`, senhas iniciais de seed (`SEED_THIAGO_PASSWORD`, `SEED_NATHALY_PASSWORD`).
- **Mídia e privacidade:** uploads salvos em volume Docker persistente (`/app/uploads`), processados com `sharp` (redimensionamento + conversão para WebP e **remoção automática de metadados EXIF/GPS** em fotos de feed/timeline/chat/avatar *[decisão do agente]*). Fotos privadas nunca ficam em pasta estática pública — são servidas por rota autenticada que valida sessão e visibilidade.

---

## 4. Abordagens Consideradas e Decisão de Arquitetura

### Abordagem 1 — Monorepo TypeScript: React + Vite (PWA) + API Node/Fastify + WebSocket + PostgreSQL *(Escolhida)*
- **Estrutura:** Monorepo (`apps/web`, `apps/api`, `packages/shared`) em TypeScript ponta a ponta.
  - `apps/web`: React + Vite + Tailwind CSS + `vite-plugin-pwa` (Workbox `injectManifest` com Service Worker dedicado para Web Push e cache offline) + Leaflet (tiles escuros).
  - `apps/api`: Fastify + WebSocket nativo (`@fastify/websocket` ou Socket.IO) + Drizzle ORM + PostgreSQL + `@google/genai` + `googleapis` + `web-push` + `sharp`. Serve também o build estático do frontend e injeta meta tags OpenGraph dinâmicas na rota pública `/` para previews bonitos ao compartilhar no WhatsApp.
  - `packages/shared`: schemas Zod, contratos de API, tipos e constantes compartilhadas.
- **Deploy Docker + Traefik:** apenas **2 containers** (`app` + `postgres:16-alpine`), tudo no mesmo origin (`https://nos.tccodes.com.br`) eliminando atrito de CORS e cookies no Safari iOS.
- **Trade-off:** sem SSR completo na página pública (mitigado pela injeção de OpenGraph no Fastify). Em troca, entrega o menor consumo de RAM na VPS, WebSockets de primeira classe, controle limpo de PWA/Push no iOS e total alinhamento com a stack Node/TypeScript que o usuário já usa.

### Abordagem 2 — Monólito Full-stack em Next.js (App Router) + SSE + PostgreSQL *(Descartada)*
- Traz SSR nativo na vitrine pública, porém exige mais trabalho manual para Service Worker/Web Push no iOS, dificulta WebSockets bidirecionais e processos persistentes (geofencing, uploads, workers) em build standalone e consome mais memória na VPS.

### Abordagem 3 — Frontend PWA + BaaS Self-Hosted (Supabase ou PocketBase) *(Descartada)*
- Supabase self-hosted sobe >10 containers pesados para 2 pessoas; PocketBase sai da stack Node/TypeScript e gera atrito nas integrações customizadas (Gemini multi-turn do SAC, resposta assistida, Google Agenda com `freeBusy` + gravação nos dois calendários, Web Push VAPID e geofencing OwnTracks).

---

## 5. Direção Visual, Identidade e Navegação

### Direção Escolhida: **Opção B — Neon Suave (OLED iOS-Native)**
- **Paleta (tokens semânticos obrigatórios em `DESIGN.md`):**
  - Canvas OLED: `#050507`
  - Superfície primária (cards): `#101015`
  - Superfície elevada / modais: `#181822`
  - Borda sutil: `rgba(255, 255, 255, 0.10)`
  - Rosa protagonista (marca, CTAs, curtidas, alertas românticos): `#FF4D94` (e `#FF85B8` para texto pequeno com contraste WCAG AA >= 4.5:1 sobre superfícies escuras)
  - Azul celeste (agenda, mapa, filtros de sorteio, informações neutras): `#38BDF8` / texto `#7DD3FC`
  - Verde esmeralda (dias livres em comum, presença "Em casa", metas concluídas, SAC resolvido): `#34D399` / texto `#6EE7B7`
  - Texto primário: `#FAFAFC` | Texto secundário: `#C4C6D0`
- **Tipografia:** `Space Grotesk` (display, marca, contadores) + `Inter` (interface/leitura, `font-variant-numeric: tabular-nums` para contadores, datas e números de protocolo do SAC).
- **Identidade e Qualidade Visual:**
  - Monograma/logo vetorial (`nós+` / `T&N`) em SVG limpo construído seguindo princípios de precisão geométrica e teste em tamanho de favicon/ícone iOS (`logo-design-skill`), gerando ícones PWA (`180x180`, `192x192`, `512x512`).
  - Design system documentado em `PRODUCT.md` e `DESIGN.md` usando `impeccable` e `ui-ux-pro-max`, com auditoria final anti-clichê (`hallmark`), alvos de toque >= 44×44px, contraste WCAG AA e suporte completo a `env(safe-area-inset-*)` no iPhone 17 Pro.

### Arquitetura de Navegação
- **Visitante sem login (`/`):** vitrine limpa com logo `nós+`, **foto de capa pública dedicada do casal** (configurada explicitamente na área logada), contadores marcados como públicos, abas alternáveis **Posts** e **Linha do Tempo** (mostrando apenas itens com `is_public = true`, com nomes/iniciais — nunca os avatares privados), curtida em posts públicos e botão discreto **"Entrar"** no topo.
- **Área Privada (autenticada) — Barra inferior com 5 abas no mobile (e rail lateral no desktop):**
  1. **Início:** Contadores românticos (públicos e privados), barra de envio rápido de notificações ("Saudade", "Te amo" + botão de mensagem livre) e Feed completo (com filtro Todos / Públicos / Privados e botão de novo post).
  2. **Nós:** Sub-abas para **Linha do Tempo**, **Ideias** (Dates, Lugares para comer, Presentes, Modo Secreto, Sorteador e Gerador Gemini) e **Metas do Casal**.
  3. **Chat:** Conversa 1:1 em tempo real com envio de fotos e aba de mídia compartilhada.
  4. **Mapa:** Localização em tempo real dos dois com seus avatares emoldurados, distância atual e gestão de Locais Salvos (cercas geográficas).
  5. **Hub:** Acesso centralizado para **Agenda do Casal (Google Agenda)**, **SAC & Pontos de Melhoria**, **Avatares & Molduras** e **Configurações** (Push iPhone, OwnTracks, Google OAuth, Contadores, Sair).

---

## 6. Especificação Funcional por Módulo

### 6.1 Autenticação e Contas
- Apenas **2 usuários fixos** (`thiago` e `nathaly`) criados via script de seed idempotente na inicialização/deploy.
- Login por usuário + senha. Sessão armazenada em PostgreSQL via cookie `HttpOnly`, `Secure` (em produção), `SameSite=Lax`, com duração longa de 30 dias (renovação deslizante) para evitar relogin constante no PWA do iPhone *[proposta do agente]*.
- **Redefinição de senha apenas via servidor:** nenhuma tela de "esqueci minha senha" e nenhum envio de e-mail. A troca ocorre exclusivamente executando comando no container da VPS:
  `docker compose exec app npm run reset-password -- --user <thiago|nathaly> --password "<nova_senha>"`
  Ao resetar, todas as sessões ativas daquele usuário são imediatamente revogadas.
- Hash de senha via `crypto.scrypt` com salt aleatório por usuário (nativo do Node, seguro e sem compilação C++ frágil em Docker) *[decisão do agente]*.

### 6.2 Vitrine Pública, Feed Público/Privado, Curtidas, Linha do Tempo e Contadores
- **Capa Pública (`couple_settings`):** foto de capa exclusiva da vitrine pública `/` (com subtítulo opcional e cidade/região configurável para o gerador de lugares), editável por qualquer um dos dois na área logada. Avatares pessoais nunca são expostos na vitrine pública.
- **Contadores Românticos (`counters`):**
  - Qualquer um dos dois pode criar, editar, ordenar e alternar `is_public`.
  - Suporte a 3 modos *[proposta do agente]*:
    1. `count_up` (ex.: "Dias amando você" desde a data do início do namoro)
    2. `since_reset` (ex.: "Dias de saudade" com botão rápido **"Nos vimos hoje — zerar"**)
    3. `countdown` (ex.: "Faltam X dias para nossa viagem / aniversário")
- **Posts do Feed (`posts`):**
  - Campos: autor (`thiago`/`nathaly`), texto, 0..N fotos (upload múltiplo), flag `is_public` (qualquer um dos dois pode alternar a qualquer momento), contador de curtidas e data.
  - **Curtidas públicas:** qualquer visitante sem login pode curtir/descurtir posts públicos. Deduplicação feita por cookie anônimo `visitor_id` (`HttpOnly`, UUID gerado no primeiro clique) + rate limit por IP *[proposta do agente]*, mantendo contagem fiel sem exigir cadastro.
- **Linha do Tempo (`timeline_items`):**
  - Campos: título, data do acontecimento (`event_date`), local (texto + coordenadas opcionais), descrição longa, fotos, autor e toggle `is_public`.
  - Exibição cronológica agrupada por ano/mês, permitindo também promover uma meta concluída para marco da linha do tempo.

### 6.3 Avatares e Estúdio de Molduras
- Qualquer um dos dois pode fazer upload/recorte (crop circular 1:1) e alterar a foto de avatar **tanto do próprio perfil quanto do perfil do outro**.
- Cada usuário possui uma **moldura ativa** selecionável entre:
  - **Molduras prontas (presets):** mínimo de 6 presets desenhados na paleta Neon Suave (ex.: *Anel Rosa Neon*, *Gradiente Rosa & Azul*, *Aura Esmeralda*, *Linha Dupla Minimal*, *Coração Discreto*, *Moldura Polaroid*).
  - **Criador de Molduras personalizadas (`avatar_frames`):** permite criar, salvar e reutilizar novas molduras definindo:
    - Tipo de borda (sólida, gradiente 2 cores, dupla, tracejada, glow suave), espessura e cores;
    - Selo/badge opcional no canto inferior (ícone SVG ou texto curto de até 6 caracteres);
    - **Ou** upload de imagem PNG transparente (sobreposição customizada sobre o avatar).
- **Privacidade dos Avatares:** tanto as fotos de avatar quanto os overlays PNG das molduras personalizadas são **estritamente privados** (servidos apenas com sessão autenticada). Na área pública `/`, visitantes veem apenas a foto de capa pública separada e os nomes/iniciais do casal.
- O componente `<FramedAvatar />` renderiza foto + moldura exclusivamente na área autenticada: topo privado, feed privado, chat, SAC e **pinos do mapa em tempo real**.

### 6.4 Notificações Push (Prontas e Personalizáveis)
- Implementação via **Web Push API (VAPID)** no Service Worker do PWA.
- Cada usuário pode ter múltiplos dispositivos inscritos (ex.: iPhone 17 Pro + desktop).
- Tela guiada em Configurações para ativar notificações no iPhone (detectando se o site já está em modo `standalone` na Tela de Início ou exibindo passo a passo visual do botão Compartilhar → Adicionar à Tela de Início).
- **Botões rápidos prontos (`quick_notifications`):** pré-populados com clássicos ("Tô com saudade ♡", "Te amo ♥", "Pensando em você", "Me liga quando puder"), totalmente editáveis (criar novos botões, editar texto/título/ícone, reordenar ou remover).
- **Notificação personalizada:** campo livre para digitar título/mensagem na hora e disparar push direto pro outro.
- Histórico recente de recados enviados/recebidos visível no app.
- Todos os outros eventos importantes (mensagem nova no chat, chegada/saída de local salvo, nova reclamação ou resposta no SAC, evento marcado na agenda) reutilizam o mesmo serviço central de Push com deep-link direto para a tela correspondente.

### 6.5 Localização em Tempo Real e Cercas Geográficas (OwnTracks — Modo Econômico)
- **Perfil padrão escolhido (iPhone 17 Pro e Samsung Galaxy S):** **Modo Econômico (`Significant`) + Regiões Nativas (`Waypoints`)**, priorizando baixo consumo de bateria no dia a dia com alertas confiáveis e instantâneos de chegada/saída (50m–150m) via CoreLocation (iOS) / Geofencing API (Android).
- **Ingestão de GPS e Transições (`POST /api/location/owntracks`):**
  - Autenticada por token secreto único por usuário (`Authorization: Bearer <token>` ou Basic Auth compatível com OwnTracks HTTP).
  - Processa **ambos** os eventos padrão do OwnTracks:
    - `_type: "location"` (`lat`, `lon`, `acc`, `batt`, `tst`, `vel`): atualiza a posição atual do usuário no mapa (em modo econômico, atualiza periodicamente a cada ~500m ou alguns minutos de deslocamento; também suporta botão no app que enfileira comando remoto `reportLocation` na próxima resposta HTTP para pedir leitura fresca).
    - `_type: "transition"` (`event: "enter" | "leave"`, `desc`, `rid`, `tst`): disparado instantaneamente pelo sistema operacional (iOS/Android) ao cruzar um local salvo, acionando a notificação push de chegada/saída.
  - **Sincronização automática de locais para os celulares (`setWaypoints`):** sempre que o casal criar, editar ou remover um local salvo no site, o backend retorna o comando padrão `setWaypoints` do OwnTracks na resposta HTTP seguinte do celular, mantendo as regiões nativas sincronizadas sem configuração manual nos apps.
  - **Limite de locais salvos:** até **20 locais salvos ativos** (respeitando o limite rígido de 20 regiões nativas do iOS CoreLocation).
  - Salva a posição atual e retém histórico recente por 7 dias (limpeza automática para privacidade e espaço em disco *[proposta do agente]*). Transmite atualizações ao vivo via WebSocket para o mapa aberto.
- **Mapa Ao Vivo:**
  - Mapa escuro minimalista (Leaflet + CartoDB Dark Matter) exibindo os dois `<FramedAvatar />` nas últimas posições conhecidas, horário relativo ("agora", "há 4 min"), bateria opcional, status de local salvo atual ("Em casa", "No trabalho") e distância em linha reta entre vocês dois.
  - Botão de pausa temporária de compartilhamento/alertas se desejado.
- **Locais Salvos e Deduplicação de Alertas (`saved_places`):**
  - Cadastro pelo mapa (toque/busca ou usar posição atual): nome, latitude, longitude, raio em metros (padrão 150m, ajustável de 50m a 2000m), toggles individuais `avisar ao chegar` e `avisar ao sair`.
  - **Proteção contra ruído e duplicidade *[decisão técnica crítica]*:** o backend unifica transições nativas (`_type: "transition"`) com checagem de respaldo por coordenadas (ignorando `acc > 100m`, com histerese de `+35m` na saída e cooldown de 3 minutos por local/usuário) garantindo zero alertas duplicados e zero spam por oscilação de GPS.
- **Tela de Setup do OwnTracks (iOS & Android):** passo a passo específico para iPhone 17 Pro (App Store) e Samsung Galaxy S (Google Play + "Bateria: Sem restrições"), com download direto de arquivo `.otrc` pré-configurado em modo `Significant` + URL + token individual do usuário.

### 6.6 Chat Interno do Casal
- Chat 1:1 em tempo real via WebSocket com reconexão automática e carregamento paginado de histórico.
- Suporte a texto, envio de 1 ou mais fotos por mensagem (com pré-visualização, compressão `sharp` e visualizador lightbox em tela cheia), indicador de "digitando..." e status de leitura ("visto").
- Aba **"Mídia"** dentro do chat reunindo todas as fotos trocadas em grade limpa.
- Dispara Web Push quando o destinatário não está com a conversa aberta em foco (com preview respeitando privacidade).

### 6.7 Ideias (Dates, Lugares para Comer, Presentes) + Sorteador + Modo Secreto + Gemini
- **Três categorias organizadas:**
  1. **Dates** (lista compartilhada de desejos)
  2. **Lugares para comer** (lista compartilhada de desejos)
  3. **Presentes:** dividido em:
     - *Desejos da Nathaly* (visível pros dois; ela preenche o que gostaria de ganhar e Thiago consulta)
     - *Desejos do Thiago* (visível pros dois; ele preenche o que gostaria de ganhar e Nathaly consulta)
     - **Modo Secreto ("Minhas ideias secretas"):** estritamente privado ao usuário logado (`owner_user_id = req.user.id` em toda consulta e escrita no banco — jamais retornado para o outro!). Permite anotar ideias de surpresa para o parceiro sem risco de spoiler.
- **Metadados dos itens:** título, descrição/notas, faixa de orçamento (`$`, `$$`, `$$$`), tags/clima (ex.: *em casa*, *romântico*, *ao ar livre*, *japonês*), link/endereço opcional e status (`Quero fazer / ganhar` vs `Já fizemos / Já dei`).
- **Sorteador ("O que vamos fazer hoje?"):** sorteia aleatoriamente (com animação visual divertida) um item de **Dates** ou **Lugares para comer**, com filtros opcionais (categoria, orçamento, apenas "ainda não fizemos") e opção de sortear de novo ou já enviar para a Agenda do Casal!
- **Gerador de Ideias via Gemini:**
  - **Lugares para comer *(lugares reais da região)*:** usa a cidade/região configurada pelo casal em Configurações + histórico/preferências das listas + filtros opcionais (tipo de comida, orçamento, ocasião) com **Google Search Grounding** na API `@google/genai` para recomendar 3–5 **restaurantes/cafés/bares reais** da região (nome real, bairro, motivo da recomendação e link/fonte verificável), prontos para salvar na lista com 1 toque.
  - **Dates *(conceitual)*:** envia ao Gemini o contexto das ideias e tags já salvas pelo casal + filtros opcionais (clima, orçamento, em casa/fora, ocasião) via chamada JSON estruturada (sem grounding externo) e retorna 3–5 sugestões criativas de rolês/dates conceituais para salvar com 1 toque.
  - **Presentes:** usa a lista de desejos do parceiro alvo + tags/gostos observados nas listas compartilhadas + contexto opcional (ocasião, orçamento, estilo) via JSON estruturado — **nunca cruzando itens secretos do outro usuário** — e permite salvar cada sugestão gerada diretamente no **Modo Secreto** do solicitante!

### 6.8 SAC do Casal (Bot de Triagem + Pontos de Melhoria + Resposta Assistida por IA)
- **Tom e Personalidade:** formal "pelo meme", imitando uma ouvidoria corporativa séria aplicada ao relacionamento, com numeração de protocolo (`SAC-2026-0001`).
- **Fluxo de Abertura (Triagem com Gemini):**
  1. O reclamante inicia um atendimento clicando em **"Abrir Reclamação"**.
  2. O bot de triagem (Gemini com system prompt formal e schema estruturado) conduz uma conversa curta e guiada coletando:
     - **Tipo/Categoria** (ex.: Atenção/Carinho, Comunicação, Pontualidade, Ciúmes, Combinados, Outro)
     - **Data/Horário do ocorrido**
     - **Resumo objetivo e relato detalhado**
     - **Nível de gravidade** (Leve / Moderado / Grave / Crítico)
     - **O que o reclamante espera como solução/melhoria**
  3. Quando os dados essenciais estiverem completos, o bot apresenta o **Cartão de Confirmação Formal** com todos os campos estruturados; o reclamante pode pedir ajustes ou clicar em **"Confirmar e Protocolar"**.
  4. Ao confirmar: cria o chamado com protocolo `SAC-AAAA-NNNN` e status `ABERTA`, envia Web Push formal ao outro parceiro e registra automaticamente na área **"Pontos de Melhoria"** do reclamado.
- **Área "Pontos de Melhoria" e Resposta Assistida por IA:**
  - Cada pessoa possui sua própria aba de Pontos de Melhoria listando os chamados recebidos (abertos, pendentes de melhoria e resolvidos) + resumo dos temas recorrentes.
  - O reclamado pode responder livremente **ou** acionar **"Resposta assistida por IA"**, escolhendo o tom desejado (*Formal pelo meme*, *Carinhosa e sincera*, *Pedido de desculpas + plano prático*); o Gemini gera rascunhos editáveis com base no relato da reclamação. Ao enviar, o status muda para `RESPONDIDA` e o reclamante recebe Push.
- **Acompanhamento pelo Reclamante:**
  - O reclamante visualiza todos os protocolos que abriu e controla as transições de status após ler a resposta:
    - `ABERTA` → `RESPONDIDA` → `RESOLVIDA`
    - `AINDA_PRECISA_MELHORAR` (mantém em destaque nos Pontos de Melhoria do outro, podendo anexar observação)
    - `CANCELADA` (desistência/arquivamento pelo reclamante)
  - Toda a troca de mensagens e histórico de status fica registrada dentro do protocolo.

### 6.9 Agenda do Casal + Google Agenda
- Visualização mensal + lista de próximos compromissos no app.
- **Modelo de Sincronização *(decisão do agente)*:** o **Nós é a fonte da verdade para eventos do casal**. Criar, editar ou cancelar um evento no app atualiza automaticamente ambos os Google Agendas conectados; na direção Google → Nós, lemos apenas disponibilidade (`freeBusy`) para destacar dias livres (sem webhooks/sync reverso de edições feitas diretamente dentro do Google Agenda na v1).
- **Conexão Google OAuth 2.0 e Múltiplos Calendários *(decisão do agente)*:** cada um conecta sua própria conta Google em Configurações (escopos: `calendar.calendarlist.readonly`, `calendar.freebusy` e `calendar.events`). Tokens de refresh são criptografados com AES-256-GCM (`ENCRYPTION_KEY`) antes de ir ao PostgreSQL. Cada pessoa escolhe **quais agendas contam como "ocupado"** no cálculo de disponibilidade (ex.: pessoal + trabalho/faculdade) e em **qual agenda gravar** os eventos do casal (`primary` por padrão).
- **Regra de "Dias Livres em Comum" *(decisão do agente)*:** o backend cruza os intervalos `freeBusy` das agendas selecionadas dos dois (sem expor títulos de reuniões pessoais/trabalho) com os eventos do casal e diferencia dois níveis visuais:
  - **Dia inteiro livre** (verde esmeralda forte): nenhum dos dois tem compromissos ou bloqueios naquele dia.
  - **Livre na janela do casal** (verde esmeralda suave): ambos estão livres durante a janela configurável do casal (padrão: 18h–23h em dias úteis, 09h–23h em fins de semana), mesmo que tenham trabalhado de dia.
  - **Dia com evento do casal** (rosa) e **ocupado** (azul/cinza discreto). Ao tocar em qualquer dia, o app mostra os intervalos livres em comum e os eventos marcados.
- **Agendamento sincronizado nos dois calendários:** ao marcar, editar ou cancelar um compromisso no app (título, data/hora início e fim, local, descrição, vínculo opcional com um item da lista de Ideias), o backend persiste no banco local **e** sincroniza automaticamente nas agendas alvo de ambos no Google (guardando `google_event_id_thiago` e `google_event_id_nathaly` para aparecer imediatamente nos dois celulares sem exigir aceite manual de convite) + envia Push ao outro.
- **Degradação graciosa:** se um ou ambos ainda não tiverem conectado o Google Agenda, o calendário do casal continua 100% funcional localmente (incluindo marcação manual de dias ocupados/livres) e avisa discretamente para conectar o Google.

### 6.10 Metas do Casal
- Lista compartilhada de metas (`goals`): título, descrição, categoria (Viagens, Financeiro, Experiências, Casa, Saúde, Outros), data alvo opcional, progresso por checklist de etapas (`goal_steps`) ou percentual manual, status (`EM_ANDAMENTO`, `CONCLUIDA`, `PAUSADA`).
- Ao concluir uma meta, botão rápido para **registrar como marco na Linha do Tempo**.

### 6.11 Preparação para Widgets Futuros (iOS)
- Expor endpoint autenticado enxuto (ex.: `GET /api/widget/summary` autenticado por token de leitura revogável por usuário) retornando os contadores principais, última mensagem/recado e próximo evento da agenda — deixando o terreno pronto para widgets via Scriptable ou app nativo na v2.

---

## 7. Modelo de Dados de Alto Nível (PostgreSQL + Drizzle)

Principais tabelas relacionais:
- `users` (`id`, `username`, `display_name`, `password_hash`, `avatar_media_id`, `active_frame_id`, `owntracks_token_hash`, `pending_waypoints_sync`, `pending_location_request`, `created_at`)
- `couple_settings` (`id`, `public_cover_media_id`, `public_subtitle`, `region_city`, `weekday_free_start`, `weekday_free_end`, `weekend_free_start`, `weekend_free_end`, `updated_at`)
- `sessions` (`id`, `user_id`, `token_hash`, `expires_at`, `created_at`)
- `media_files` (`id`, `storage_path`, `mime_type`, `width`, `height`, `size_bytes`, `owner_user_id`, `visibility_scope` [`public_cover` | `post` | `timeline` | `private_avatar` | `private_frame` | `private_chat`], `created_at`)
- `avatar_frames` (`id`, `name`, `is_preset`, `config_json`, `overlay_media_id`, `created_by`, `created_at`)
- `counters` (`id`, `label`, `mode`, `reference_date`, `accent_color`, `is_public`, `sort_order`, `updated_at`)
- `posts` (`id`, `author_id`, `content`, `is_public`, `created_at`, `updated_at`) + `post_media` + `post_likes` (`post_id`, `voter_key`, `created_at`)
- `timeline_items` (`id`, `author_id`, `title`, `description`, `event_date`, `location_name`, `lat`, `lng`, `is_public`, `created_at`) + `timeline_media`
- `push_subscriptions` (`id`, `user_id`, `endpoint`, `p256dh`, `auth`, `device_label`, `created_at`)
- `quick_notifications` (`id`, `title`, `body`, `icon`, `sort_order`) + `notification_logs` (`id`, `sender_id`, `recipient_id`, `title`, `body`, `category`, `deep_link`, `created_at`)
- `saved_places` (`id`, `name`, `lat`, `lng`, `radius_meters`, `notify_enter`, `notify_exit`, `color`, `created_at`)
- `location_states` (`user_id`, `lat`, `lng`, `accuracy`, `battery`, `recorded_at`, `inside_place_ids_json`, `last_transition_json`) + `location_history` (retido por 7 dias)
- `chat_messages` (`id`, `sender_id`, `body`, `read_at`, `created_at`) + `chat_message_media`
- `ideas` (`id`, `category` [`date` | `food` | `gift`], `target_user_id` [nullable], `is_secret`, `owner_user_id`, `title`, `notes`, `budget_tier`, `tags_json`, `url`, `status`, `source` [`manual` | `gemini`], `created_at`)
- `sac_tickets` (`id`, `protocol_code`, `complainant_id`, `respondent_id`, `category`, `occurred_at`, `severity`, `summary`, `details`, `expected_resolution`, `status`, `triage_transcript_json`, `created_at`, `updated_at`) + `sac_messages` (`id`, `ticket_id`, `sender_id`, `body`, `ai_assisted`, `created_at`) + `sac_status_history`
- `google_integrations` (`user_id`, `google_email`, `encrypted_refresh_token`, `target_calendar_id`, `freebusy_calendar_ids_json`, `connected_at`)
- `couple_events` (`id`, `title`, `description`, `location`, `starts_at`, `ends_at`, `all_day`, `created_by`, `google_event_id_thiago`, `google_event_id_nathaly`, `linked_idea_id`, `created_at`) + `manual_busy_days`
- `goals` (`id`, `title`, `description`, `category`, `target_date`, `status`, `created_by`, `completed_at`, `created_at`) + `goal_steps` (`id`, `goal_id`, `label`, `done`, `sort_order`)

---

## 8. Docker, Traefik e Documentação de Deploy via Agente (`DEPLOY.md`)

- **Containers (`docker-compose.yml`):**
  1. `app`: build multi-stage (Node 22 slim) servindo API REST, WebSocket, frontend PWA compilado e endpoint seguro de mídia; conectado à rede interna do banco e à rede externa do Traefik (nome configurável via `TRAEFIK_NETWORK`, padrão `traefik`).
  2. `postgres`: `postgres:16-alpine` com volume persistente `pgdata` e healthcheck.
- **Labels Traefik:** roteamento HTTPS para `Host(\`nos.tccodes.com.br\`)`, redirecionamento HTTP→HTTPS, `certresolver` configurável via `.env` (ex.: `letsencrypt`), suporte transparente a WebSocket.
- **Documentação para agente na VPS (`DEPLOY.md`):**
  - Checklist de pré-requisitos (DNS apontando `nos.tccodes.com.br` → IP da VPS, rede Traefik ativa, portas 80/443).
  - Passo a passo exato e copiável de geração do `.env` (chaves `SESSION_SECRET`, `ENCRYPTION_KEY`, tokens OwnTracks e par VAPID via comando `npm run generate-vapid`).
  - Guia conciso de criação das credenciais externas (Gemini API key com observação sobre cota de Search Grounding para lugares reais + Google Cloud OAuth Consent Screen com escopos `calendar.calendarlist.readonly`, `calendar.freebusy`, `calendar.events` + URI de callback `https://nos.tccodes.com.br/api/calendar/google/callback` + configuração opcional de `/.well-known/assetlinks.json` para PWAPK no Android).
  - Comandos determinísticos de deploy, migração automática/explicitável, seed inicial das contas, verificação de saúde (`GET /api/health`), backup do PostgreSQL + `/app/uploads` e troca de senha via CLI.

---

## 9. Escopo, Tamanho do Projeto e Fases de Execução

Este é um **projeto completo multi-módulo** (11 áreas funcionais + PWA iOS + IA Gemini + Google Calendar + GPS/Geofencing + Docker/Traefik). Para manter qualidade alta, verificação contínua e código limpo desde o dia 1, o desenvolvimento será organizado em fases sequenciais sobre o mesmo repositório:

1. **Fase 0 — Init Harness e Fundação:** estrutura do monorepo TypeScript, configuração das skills/design system (`PRODUCT.md`, `DESIGN.md`, SVG logo `nós+`, manifesto PWA), PostgreSQL + Drizzle + migrations, autenticação de 2 usuários + CLI de reset de senha, Docker + Traefik + `DEPLOY.md`, suíte base de testes (Vitest) e smoke check de saúde.
2. **Fase 1 — Identidade, Vitrine Pública e Memórias:** Contadores configuráveis, Feed público/privado + curtidas anônimas, Linha do Tempo completa, upload/compressão de imagens com controle de privacidade e Estúdio de Avatares & Molduras.
3. **Fase 2 — Tempo Real e Experiência Mobile iPhone:** Chat privado em tempo real com fotos e galeria, Web Push (VAPID + botões rápidos + mensagem custom), Mapa ao vivo + ingestão OwnTracks + motor de Geofencing + setup `.otrc`.
4. **Fase 3 — Inteligência Gemini, SAC, Agenda e Metas:** Ideias (Dates/Lugares/Presentes + Modo Secreto + Sorteador + Gerador Gemini), SAC do Casal (bot formal de triagem + Pontos de Melhoria + resposta assistida por IA), Agenda do Casal + Google Calendar OAuth/sync e Metas do Casal.
5. **Fase 4 — Auditoria Visual, Hardening e Verificação Final:** revisão de UI/UX e acessibilidade (`impeccable`, `ui-ux-pro-max`, `hallmark`), revisão de isolamento de dados privados/secretos, testes automatizados ponta a ponta e validação do build Docker completo.

---

## 10. O Que Fica a Cargo do Implementador (Builder)

- Escolha exata das bibliotecas auxiliares de UI (ex.: `lucide-react` para ícones, `react-easy-crop` ou canvas nativo para crop de avatar, `framer-motion` ou CSS transitions leves para o sorteador).
- Modelo específico do Gemini usado como padrão configurável via env (`GEMINI_MODEL`, ex.: `gemini-2.5-flash` para respostas rápidas e baixo custo no SAC e gerador de ideias).
- Estratégia de polling/cache do `freeBusy` do Google Calendar (ex.: cache de 5 minutos em memória/banco com botão "Atualizar agora").
- Estruturação interna detalhada de rotas, middlewares, componentes e testes unitários/integração por fase.
