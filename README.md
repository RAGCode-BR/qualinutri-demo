# Qualinutri — Calculadora & Política Comercial

Aplicação interna para consulta da política comercial, cálculo de pedidos e gestão de clientes e orçamentos. A migração preserva o comportamento do sistema legado e separa interface, domínio financeiro e persistência.

## Tecnologias

- React 19, TypeScript e Vite;
- Vitest para testes de caracterização;
- Supabase Auth, Postgres e Row Level Security;
- migrations SQL versionadas em `supabase/migrations`.

## Configuração local

Requisito: Node.js compatível com Vite 8.

```bash
npm ci
npm run dev
```

`npm run dev` abre em http://localhost:5173 com login e com o cadastro de clientes do Supabase. Precisa do `.env` com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (modelo em `.env.example`). No primeiro login em cada navegador, o sistema envia ao banco os clientes que estavam guardados nele.

`npm run dev:demo` abre a demonstração sem login, com dados fictícios.

## Verificação

```bash
npm run check
```

Esse comando executa os testes, a verificação TypeScript, o build de produção e uma checagem para impedir que o catálogo comercial de referência apareça no JavaScript público. As fórmulas financeiras são protegidas por testes em `tests/characterization`.

## Deploy na Cloudflare

O Worker `qualinutri-demo` usa os arquivos estáticos gerados pelo Vite. A configuração está em `wrangler.jsonc` e os cabeçalhos estão em `public/_headers`.

O deploy pelo terminal compila a demonstração com `VITE_CLEAN_WORKSPACE=1` e verifica o JavaScript público antes do envio. Os registros criados na demo ficam no armazenamento do navegador, separado por endereço do site.

### Transferência de HTTP para HTTPS

A página `/transferencia.html` funciona sem iniciar a demo e sem acessar o Supabase. Em uma versão que já inclua a ferramenta, feche as outras abas da demo e abra a página no endereço **HTTP** que contém os dados. Baixe a cópia e abra a mesma página em **HTTPS** para restaurá-la. Use o mesmo navegador e perfil em que os dados foram gravados. Depois de restaurar, confira os cadastros, orçamentos e arquivos na demo e guarde a cópia até concluir a validação.

A cópia inclui a área de trabalho, cadastros importados, arquivos originais e evidências que foram gravados no navegador. O limite é de 128 MiB por arquivo. A cópia não tem senha e deve ficar em local seguro. Se o destino já tiver registros diferentes, a recuperação é interrompida. Se a gravação falhar durante a recuperação, conserve a mesma cópia para tentar novamente.

Antes de ativar um redirecionamento em produção, valide a etapa de exportação no endereço de origem enquanto ele ainda estiver disponível. A transferência usa o navegador, não exige migration SQL e não altera os dados do sistema principal.

### Comandos locais

```bash
npm run preview:cloudflare   # compila e serve localmente com o mesmo motor da Cloudflare
npm run deploy               # compila e publica direto pelo terminal (exige npx wrangler login)
```

A versão do Node usada no build está em `.node-version`.

Para publicar a cada push, conecte o repositório em **Workers & Pages → qualinutri-demo → Settings → Builds**, selecione a branch `main` e configure `npm test` como comando de build e `npm run deploy` como comando de deploy.

## Supabase

Para operações da CLI, copie `.env.supabase-cli.example` para `.env.supabase-cli`, informe um token com escopo para este projeto e restrinja o arquivo ao usuário local:

```bash
chmod 600 .env.local .env.supabase-cli
npm run db:push:dry
npm run db:lint
```

Scripts disponíveis:

- `npm run db:push`: aplica migrations pendentes no projeto vinculado;
- `npm run db:types`: regenera os tipos TypeScript do schema remoto;
- `npm run db:seed:generate`: regenera `supabase/seed.sql` a partir do snapshot comercial versionado.

## Referências

- `src/data/commercial-snapshot.json`: snapshot versionado dos dados extraídos do sistema legado;
- `src/ARCHITECTURE.md`: organização da aplicação;
- `docs/supabase-data-model.md`: modelagem e decisões do banco;
- `tests/characterization/README.md`: regras atuais preservadas e inconsistências conhecidas.

### GitHub Pages da demonstração

O workflow `.github/workflows/pages.yml` publica a branch `main` em
https://ragcode-br.github.io/qualinutri-demo/.
O build usa a base `/qualinutri-demo/`, executa os testes e verifica que o
catálogo comercial de referência não está no JavaScript público.
A versão publicada exige login e guarda o cadastro de clientes no Supabase
(`VITE_CLOUD_WORKSPACE=1`, com o endereço e a chave pública no próprio
workflow). As demais áreas ainda ficam no navegador de cada aparelho. Para
desligar o login, troque essas variáveis por `VITE_CLEAN_WORKSPACE: "1"`; o
argumento `--cloud-workspace` do passo de verificação deve sair.
