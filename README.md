# Nós (`nós+`) — `nos.tccodes.com.br`

Aplicativo privado do casal e vitrine pública romântica em estilo OLED minimalista, feito sob medida para **Thiago** e **Nathaly**.

Dois mundos na mesma origem (`https://nos.tccodes.com.br`): uma vitrine aberta para quem recebe o link (com apenas o que o casal marca como público) e um espaço privado rápido, pensado primeiro para uso diário no iPhone 17 Pro e no Samsung Galaxy S.

---

## Módulos

- **Vitrine Pública (`/`)** — Galeria aberta (`is_public = true`) com foto de capa do casal, contadores públicos, posts públicos com curtidas anônimas (deduplicadas por `visitor_id`), linha do tempo pública e meta tags Open Graph para previews no WhatsApp. Nunca expõe avatares privados ou dados internos.
- **Feed & Curtidas (`/app`)** — Posts privados ou públicos com upload de fotos reencodadas em WebP via `sharp` (remoção automática de metadados EXIF/GPS), edição e curtidas.
- **Linha do Tempo (`/app/nos`)** — Marcos da história do casal com controle individual de visibilidade pública ou privada.
- **Contadores (`/app/nos`)** — Contagem progressiva, regressiva ou desde o último reset para datas importantes.
- **Avatares & Molduras (`/app/hub/avatares`)** — Fotos de perfil do casal com **6 molduras preset** (*Neon Rosa*, *Azul Elétrico*, *Aurora Nós*, *Esmeralda Suave*, *Minimal OLED* e *Pulso Tracejado*) e criação de molduras personalizadas com overlay PNG.
- **Chat 1:1 + Galeria (`/app/chat`)** — Conversa em tempo real via WebSocket (`/api/ws`) com confirmação de leitura e galeria compartilhada de mídias enviadas no chat.
- **Web Push VAPID + Atalhos Rápidos (`/app/hub/notificacoes`)** — Notificações nativas (iOS Tela de Início e Android) e **4 atalhos rápidos** padrão (*Tô com saudade*, *Te amo*, *Pensando em você*, *Me liga quando puder*), editáveis, além de envios personalizados e histórico.
- **Mapa OwnTracks + 20 Locais + `.otrc` (`/app/mapa`)** — Localização compartilhada via HTTP, até **20 locais salvos** (limite nativo de regiões CoreLocation no iOS), histórico de 7 dias, filtros anti-ruído de GPS e download individual do arquivo de configuração `.otrc`.
- **Ideias + Sorteador + Modo Secreto + Gemini (`/app/nos`)** — Banco de ideias de encontros e comidas, sorteador, lista de desejos, **Modo Secreto** (presentes estritamente privados para `owner_user_id`, nunca visíveis ao parceiro nem enviados à IA dele) e sugestões locais reais via **Gemini + Google Search Grounding**.
- **SAC do Casal (`/app/hub/sac`)** — Ouvidoria séria pelo meme com bot de triagem formal, protocolos `SAC-AAAA-NNNN`, gravidade, **Pontos de Melhoria**, transições de status e rascunhos de resposta gerados por IA em tons selecionáveis.
- **Agenda do Casal + Google Calendar (`/app/hub/agenda`)** — Calendário mensal compartilhado, janelas livres em comum, dias ocupados manuais e integração OAuth 2.0 com o Google Agenda (`freeBusy` sem expor títulos de eventos externos + sincronização bidirecional de eventos do casal).
- **Metas + Promoção à Linha do Tempo (`/app/nos`)** — Metas compartilhadas do casal com promoção direta para a Linha do Tempo ao serem concluídas.
- **API de Widgets iOS (`/api/widget/summary`)** — Endpoint minimalista autenticado por cookie de sessão ou token bearer revogável (`Authorization: Bearer nosw_...`, gerenciado em `/api/widget/tokens`), pronto para Scriptable ou widgets nativos futuros.

---

## Stack & Estrutura do Monorepo

- **Frontend (`apps/web`, `@nos/web`)** — React 19, Vite 6, Tailwind CSS 4, React Router 7, Leaflet e `vite-plugin-pwa` (Workbox).
- **Backend (`apps/api`, `@nos/api`)** — Fastify 5, Drizzle ORM, PostgreSQL 16, `@fastify/websocket`, `sharp`, `web-push`, `@google/genai`, `@googleapis/calendar` e `google-auth-library`.
- **Compartilhado (`packages/shared`, `@nos/shared`)** — Schemas Zod, tokens visuais (`NEON_SUAVE_TOKENS`), presets e utilitários comuns.

```text
.
├── apps/
│   ├── api/          # API Fastify, WebSocket, migrações Drizzle e CLIs
│   └── web/          # SPA/PWA React + Vite + Service Worker
├── packages/
│   └── shared/       # Contratos Zod, constantes e presets compartilhados
├── Dockerfile
├── docker-compose.yml
├── .env.example
├── DEPLOY.md
├── DESIGN.md
└── PRODUCT.md
```

---

## Desenvolvimento Local

Pré-requisitos: Node.js 22+ e PostgreSQL 16 em execução.

```bash
# 1. Instalar dependências do monorepo
npm install

# 2. Copiar variáveis de ambiente e ajustar DATABASE_URL + senhas iniciais
cp .env.example .env

# 3. Compilar os workspaces (necessário antes de rodar os CLIs em dist/cli/)
npm run build

# 4. Aplicar migrações (0000..0003) e popular contas iniciais, molduras e atalhos
npm run db:migrate
npm run db:seed

# 5. Verificação completa
npm test
npm run typecheck
npm run build
```

> **Dica:** Para gerar chaves Web Push localmente, execute `npm run generate-vapid` e copie `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` para o `.env`.

---

## Autenticação & Segurança

- **Duas contas fixas (`thiago` e `nathaly`):** não há cadastro público nem recuperação de senha por e-mail.
- **Seed inicial via `.env`:** `db:seed` cria apenas as contas ausentes usando `SEED_THIAGO_PASSWORD` e `SEED_NATHALY_PASSWORD` (além de `couple_settings`, 6 molduras preset e 4 atalhos de notificação). Após o seed, essas variáveis podem ser limpas.
- **Sessões seguras:** hash com `crypto.scrypt`, sessões de 30 dias no PostgreSQL com cookies `HttpOnly`, `Secure` (em produção) e `SameSite=Lax`, e tokens OAuth do Google criptografados com AES-256-GCM (`ENCRYPTION_KEY`).
- **Redefinição de senha somente no servidor:** revoga imediatamente todas as sessões ativas da conta:

  ```bash
  # Em produção (VPS / Docker)
  docker compose exec -T app npm run reset-password -- --user thiago --password '<nova_senha_min_8_chars>'

  # Em desenvolvimento local
  npm run reset-password -- --user nathaly --password '<nova_senha_min_8_chars>'
  ```

---

## Documentação

- [DEPLOY.md](./DEPLOY.md) — Runbook determinístico de deploy na VPS (Docker Compose + Traefik), integrações externas, smoke tests, backups e setup móvel.
- [DESIGN.md](./DESIGN.md) — Linguagem visual OLED minimalista, tokens de cor, tipografia, espaçamento e safe areas.
- [PRODUCT.md](./PRODUCT.md) — Escopo do produto, público, limites de privacidade e não-objetivos da v1.
