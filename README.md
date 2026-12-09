# Culto Administrativo — Igreja de Itaituba

Sistema online para organizar o culto administrativo anual: dirigentes das 54 congregações, departamentos gerais e departamentos locais do Templo Central, com histórico de cada ano.

- **Endereço do sistema:** https://pretolancer01.github.io/culto-administrativo-itaituba/
- **Acesso:** somente com login (e-mail e senha) de usuários autorizados.
- **Funciona no computador e no celular**, sincronizado: o que for alterado em um aparelho aparece no outro em segundos.
- **Internet oscilando?** As alterações ficam guardadas no aparelho e são enviadas sozinhas quando a conexão volta (o indicador no topo mostra "⚠ Sem internet · N pendentes" e depois "● Sincronizado").

> **Privacidade:** este repositório contém **apenas o código**. Nenhum nome de dirigente, decisão da reunião, senha ou chave fica aqui. Os dados ficam no banco Supabase, protegido por login e por regras de acesso no próprio banco (quem não está na lista de autorizados não vê nada, nem mesmo com o link).

---

## Como funciona (arquitetura)

| Parte | Onde fica |
|---|---|
| Tela (HTML/CSS/JS, sem instalação) | GitHub Pages, publicada automaticamente a partir deste repositório |
| Banco de dados, login, tempo real | Supabase (plano gratuito), região São Paulo |
| Chaves de acesso | Segredos do GitHub (`SUPABASE_URL`, `SUPABASE_ANON_KEY`) → viram o `config.js` na publicação |
| Histórico de alterações | Tabela `auditoria` no banco (quem, o quê, quando), com botão "Desfazer" |
| Backup automático | A cada hora (se houve alteração), ao abrir e ao fechar cada ano; 90 dias guardados |

A chave `anon`/`publishable` do Supabase é feita para ficar no navegador: sozinha ela não dá acesso a nada. Toda leitura e escrita exige login **e** que o e-mail esteja na tabela `usuarios_autorizados`. Nunca use a chave `service_role` neste sistema.

---

## Configuração (uma vez só)

### 1. Banco de dados (Supabase)
1. Entre em **supabase.com** → *New project* → região **South America (São Paulo)**. Guarde a senha do banco só com você.
2. Menu **SQL Editor** → *New query* → cole **todo** o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) → **Run**.
   - Se aparecer o aviso sobre `pg_cron`, vá em **Database → Extensions**, ative **pg_cron** e rode o arquivo de novo (é seguro rodar mais de uma vez).
3. **Authentication → Sign In / Providers → Email**: desligue **"Allow new users to sign up"** (ninguém pode criar conta sozinho).
4. **Authentication → URL Configuration**: em *Site URL* coloque `https://pretolancer01.github.io/culto-administrativo-itaituba/` (usado no link de "Esqueci minha senha").

### 2. Login do Elias (e de outros usuários autorizados)
1. **Authentication → Users → Add user → Create new user**: e-mail do Elias, uma senha forte, marque **Auto Confirm User**.
2. **SQL Editor**, rode (trocando o e-mail):
   ```sql
   insert into usuarios_autorizados (email, nome) values ('email.do.elias@exemplo.com', 'Elias Ribeiro');
   ```
3. Para autorizar mais alguém, repita os dois passos. Para tirar o acesso:
   ```sql
   delete from usuarios_autorizados where email = 'email@exemplo.com';
   ```

### 3. Publicação (GitHub)
1. No Supabase, **Project Settings → API**: copie a **Project URL** e a chave **anon / publishable**.
2. No GitHub: **Settings → Secrets and variables → Actions → New repository secret**:
   - `SUPABASE_URL` = Project URL
   - `SUPABASE_ANON_KEY` = chave anon/publishable
3. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Actions → Publicar sistema → Run workflow** (depois disso, toda alteração na `main` publica sozinha).

---

## Primeiro acesso
1. Abra o endereço do sistema e entre com o e-mail e a senha do Elias.
2. Como o banco está vazio, vá em **Mais → Configuração inicial** e cole a lista atual, uma linha por congregação:
   ```
   Congregação Bela Vista; João da Silva
   Congregação Monte Sião; Pedro Souza; Área 2
   ```
   (a área é opcional; também dá para colar direto do Excel ou escolher um arquivo `.csv`). A ordem das linhas é a ordem de leitura.
3. Informe o ano dos dirigentes atuais (ex.: 2026), o ano do próximo culto (2027) e a data (02/01/2027). O sistema guarda a lista atual como histórico e já abre o novo ano partindo dela.
4. Em **Mais → Timbrado e assinatura**, coloque o nome oficial da igreja e envie a logo.

## Uso na reunião

**No computador:** aba **Congregações** → clique no nome do dirigente, digite e escolha na lista (setas ↑↓ + Enter). Depois de confirmar, o cursor pula para a próxima congregação.

**No celular:** as abas ficam embaixo. Toque no campo, digite e toque no nome sugerido. Dica: no navegador, use "Adicionar à tela inicial" para abrir como aplicativo.

Regras automáticas:
- Escolher alguém que já está em outra congregação **tira ele de lá** (ela fica vazia).
- Nome que não existe vira **novo dirigente** (aparece com a etiqueta NOVO).
- Quem estava na congregação vai para o **stand-by** (continua cadastrado).
- **✕** limpa a congregação e devolve o dirigente ao stand-by.
- Sair do campo sem Enter/sem escolher **não grava nada** (evita nome pela metade).
- Toda troca mostra um aviso com **Desfazer**.
- Situação de cada congregação: *A definir, Permanece, Remanejado, Novo dirigente, Aguardando ligação, Confirmado*. O botão **✓ Permanece** aparece quando o dirigente é o mesmo do ano anterior.

**Stand-by:** mostra quem ficou de fora (era dirigente no ano anterior) e a lista de espera. Cadastre ali os obreiros observados pelo pastor presidente sem alocar em congregação. "Colocar em…" aloca direto. ✎ corrige o nome.

**Departamentos:** só o nome do líder; "＋ Adicionar líder" para mais de um. **✎ Editar departamentos** para adicionar, renomear, reordenar, remover ou marcar como pendente (ex.: Conselho Fiscal). Vice-presidentes também ficam aqui e podem ser adicionados ou removidos.

**Resumo:** quantas congregações têm dirigente, vazias, stand-by, novos, aguardando ligação e alerta se o mesmo nome aparecer em dois lugares (o banco também impede isso).

## Impressão e PDF
- **Ctrl+P** ou o botão 🖨️ imprime o **documento final** para o púlpito: timbrado com logo, título, data, congregações numeradas em negrito com linha pontilhada até o dirigente, depois departamentos gerais e departamentos locais do Templo Central, assinatura do pastor presidente e data/hora da geração.
- **Mais → Folha em branco**: os mesmos nomes de congregações e departamentos com linha livre para escrever à mão (opcional: dirigente atual em letra pequena).
- **PDF:** na janela de impressão escolha **"Salvar como PDF"**.
- Se as congregações tiverem **área** preenchida, o documento sai agrupado por área; senão, lista única na ordem cadastrada.

## Fechar o ano e começar o próximo
- **Mais → Ano → Fechar este ano**: guarda a lista final no histórico (consultável e imprimível em "Histórico por ano"). Pode ser reaberto se precisar.
- **Começar novo ano**: cria o próximo ano já com os dirigentes do ano anterior, todos como "A definir", para só fazer as trocas na reunião.

## Backup e recuperação
- **Automático:** a cada hora (quando houve alteração), ao abrir e ao fechar o ano. Ficam 90 dias; os manuais ficam para sempre.
- **Mais → Histórico de alterações:** mostra quem alterou, o quê e quando. **Desfazer** volta aquele registro como era antes.
- **Mais → Backups → Restaurar:** volta todos os dados para o momento do backup (antes, o sistema guarda o estado atual).
- **Baixar arquivo de backup:** salva um `.json` com tudo no seu computador. **Restaurar de arquivo** carrega esse arquivo de volta. Guarde esses arquivos em local seguro: eles contêm os nomes.

## Atualizar o sistema (código)
Toda alteração enviada para a branch `main` é testada (**Actions → Testes**) e publicada (**Actions → Publicar sistema**). Para registrar uma versão: **Actions → Publicar versão → Run workflow** (ex.: `v1.0.0`).

Para testar no próprio computador com dados fictícios:
```bash
npm install
npm test            # testes do banco (PostgreSQL embutido) e das regras
npm run test:ui     # testes da tela num navegador real (gera capturas e PDFs em test-results/)
npm run demo        # abre http://localhost:8080 — senha demo1234
```

## Estrutura
```
index.html, css/, js/         tela do sistema
js/logic.js                   regras (dirigentes, stand-by, resumo)
js/store.js                   sincronização e fila offline
js/print.js, css/print.css    documento final e folha em branco
supabase/schema.sql           banco: tabelas, regras, segurança, auditoria, backups
tests/                        testes automáticos
.github/workflows/            testes, publicação e versões
```

## Pendências a confirmar
- Nome oficial completo da igreja e logo (preencher em **Mais → Timbrado**).
- Composição do Conselho Fiscal (marcado como pendente em Departamentos).
- Definição na reunião sobre áreas e vice-presidentes (ambos editáveis).
