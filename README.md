# Culto Administrativo — Igreja de Itaituba

Sistema online para organizar o culto administrativo anual: dirigentes das 54 congregações, departamentos gerais e departamentos locais do Templo Central, com histórico de cada ano.

- **Endereço do sistema:** https://pretolancer01.github.io/culto-administrativo-itaituba/
- **Quem altera:** somente o editor (Elias), com e-mail e senha.
- **Quem só acompanha:** os pastores convidados, cada um com um **código de acesso** (sem senha, sem cadastro). Eles veem tudo ao vivo, mas não conseguem alterar nada. O código pode ser cancelado a qualquer momento. Os obreiros não têm acesso.
- **Feito para tablet e celular** (cada um com layout próprio) e também funciona no computador, sincronizado: o que o editor altera aparece nos outros aparelhos em segundos.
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
4. Em **Mais → Cabeçalho e assinatura**, confira o nome da igreja e o pastor presidente. A logo da igreja já vem no sistema (pode ser trocada ali).

## Acessos dos pastores (somente leitura)
1. Entre como editor → **Mais → Acessos dos pastores → ＋ Novo acesso** → digite o nome (ex.: *Pr. João*).
2. O sistema mostra um código como `K7MP-3QXA`. Envie ao pastor com o endereço do sistema.
3. O pastor abre o endereço, digita o código e entra. O aparelho fica conectado e atualiza sozinho (a cada poucos segundos) enquanto houver internet.
4. **Cancelar** tira o acesso na hora (a tela dele volta para a entrada). **Reativar** devolve o mesmo código. **🗑** apaga.
5. Segurança: o código não dá acesso às tabelas; ele só permite chamar a função de leitura `leitura_dados`, que devolve os dados do sistema (sem histórico, sem backups, sem a lista de acessos). Depois de 10 códigos errados em 15 minutos, a entrada é bloqueada temporariamente.

- **Apagar todos os códigos** (Mais → Acessos): todos os códigos deixam de funcionar na hora e somem da lista; quem estiver vendo é desconectado. Pede confirmação. Depois gere códigos novos.
## Uso na reunião (modelo Fica / Vaga)

Ao abrir o ano novo, **todas as congregações começam "Aguardando decisão"**. Cada cartão mostra, à esquerda, o dirigente do ano anterior (com a sigla do cargo: Pr., Ev., Pb., Dc., Aux.) e, à direita, a decisão do ano novo:

- **Fica** (verde): o mesmo dirigente continua.
- **Vaga** (amarelo): a congregação aguarda novo dirigente e o antigo volta para os disponíveis. Aparece o campo para escolher: digite parte do nome (sem precisar de acento) e escolha na lista. A lista mostra o cargo e se a pessoa ainda "aguarda decisão" na congregação dela.
- **Novo** / **Remanejado** (azul): nome que não existia é cadastrado como novo obreiro. Quem veio de outra congregação aparece como remanejado.
- Escolher alguém cuja congregação ainda aguardava decisão **deixa aquela congregação vaga** automaticamente.
- **✕** tira o nome escolhido (a congregação volta a ficar vaga).
- Sair do campo sem escolher na lista **não grava nada**.
- Toda ação mostra um aviso com **Desfazer** (desfaz tudo o que aquela ação mudou, inclusive a outra congregação que ficou vaga). O aviso com Desfazer fica 12 segundos na tela; tocar no texto fecha. Para voltar ações mais antigas, use **Mais → Histórico de alterações**. Na sequência, os botões Fica/Sai ficam sempre no mesmo lugar, mesmo com nome longo (o nome ocupa até duas linhas). Botões de anotação e caixas de seleção têm toque maior. **Diretoria:** o botão **＋ Vice-presidente** cria o próximo número (3º, 4º…) logo depois do último, e o botão Desfazer do aviso desfaz a criação. **Nomes do cadastro:** ao digitar um nome igual ao de um obreiro cadastrado (e sem outro que comece igual), o sistema completa o nome e grava na hora, sem precisar de Enter. Se a pessoa já estiver em outra congregação, continua perguntando antes de mover.
- **Decidir em sequência** (botão no alto da aba Congregações): mostra **uma congregação por vez**, na ordem, com o dirigente do ano anterior e só dois botões grandes: **✓ Fica** ou **✕ Sai**. Ao tocar, passa sozinho para a próxima. "Pular por enquanto" deixa uma para o fim. Quando todas estiverem decididas, **Ver só as vagas** abre a lista apenas com as congregações vagas, para escolher os novos dirigentes.
- **Áreas:** as congregações aparecem **uma área por vez**, com as áreas em abas lado a lado (Área 01, Área 02…). Toque na área ou arraste a lista para o lado. A busca procura em todas as áreas.

**Telas:** no **celular** o menu fica embaixo e os cartões em uma coluna. No **tablet em pé** o menu fica em cima e cada cartão mostra "antes" e "depois" lado a lado. No **tablet deitado** e no **computador** o menu fica na lateral e as congregações em duas colunas. Dica: no navegador, use "Adicionar à tela inicial" para abrir como aplicativo.

**Obreiros:** o banco de obreiros com cargo, nome completo e congregação onde congrega. Busque pelo nome, filtre por cargo (Pastor, Evangelista, Presbítero, Diácono, Auxiliar) e por situação (disponíveis, aguardando decisão, dirigentes, líderes). **✎** corrige nome, cargo e congregação. **Colocar em…** escolhe a congregação direto. **＋ Cadastrar obreiro** adiciona alguém novo.

**Departamentos:** em três blocos, **Diretoria Geral**, **Departamentos Gerais** e **Templo Central**. Ao digitar o líder, a lista sugere os obreiros cadastrados (o cargo sai no documento). Também aceita nomes livres (ex.: irmãs que lideram departamentos). "＋ Adicionar líder" para mais de um. **✎ Editar departamentos** para adicionar, renomear, reordenar, remover ou marcar como pendente.

**Dirigentes:** só consulta. Lista limpa de quem ficou à frente de cada congregação no ano escolhido (por área, com a situação: Fica, Novo, Remanejado de…, Vaga, Aguardando). Filtros: todas, com dirigente, sem dirigente. Os pastores com código também veem.

**Promoções:** na aba Obreiros, **⬆ Promover** registra a promoção no culto do ano (ex.: Diácono → Presbítero; Auxiliar → Diácono; irmão → Auxiliar). O sistema sugere o próximo cargo. O cadastro passa a ter o cargo novo, e o ano anterior continua mostrando o antigo. Aparece: quadro **Promoções** no Resumo (com Desfazer), filtro "Promovidos" em Obreiros, selo **⬆ promovido** nos cartões e na aba Dirigentes, e a seção **Promoções** no documento impresso e no modo púlpito. O ✎ do obreiro serve só para corrigir o cadastro (não registra promoção). Recomeçar o ano desfaz as promoções do ano. Se o cargo de um promovido mudar por outro caminho (✎ ou Desfazer do histórico), a promoção acompanha: some se ele voltou ao cargo de antes, ou passa a mostrar o cargo novo. No histórico de alterações, as promoções aparecem por extenso; para desfazê-las, use o quadro Promoções no Resumo.

**Anotação (📝):** em cada congregação, um texto curto para o ano. Só o editor vê; não aparece para os pastores nem no documento.

**Resumo:** quantas aguardam decisão, quantas ficam, vagas, novos e remanejados, quem saiu, e alerta se o mesmo nome aparecer em dois lugares (o banco também impede isso).

## Impressão e PDF
- **Ctrl+P** ou o botão 🖨️ imprime o **documento final** para o púlpito: timbrado dourado com a logo (sem endereço), título, data, Diretoria Geral, congregações numeradas com linha pontilhada até o dirigente (com a sigla do cargo), departamentos gerais e do Templo Central, assinatura do pastor presidente e data/hora da geração.
- **Mais → Folha em branco**: os mesmos nomes de congregações e departamentos com linha livre para escrever à mão (opcional: o dirigente do ano anterior em letra pequena, como "atual").
- **Mais → três arquivos Word para baixar**, cada um com a folha em branco no layout dos documentos oficiais (Arial, grade preta, cada área com a sua cor e a sede em destaque): **Dirigentes** (congregações por área, numeradas 01, 02…), **Departamentos** (Diretoria Geral, Área Administrativa e Departamentos Gerais) e **Templo Central** (departamentos locais). Abrem no Word ou no LibreOffice para imprimir. Sem telefones nem endereços; o dirigente do ano anterior aparece em letra pequena se a caixa "mostrar o atual" estiver marcada.
- **PDF:** na janela de impressão escolha **"Salvar como PDF"**.
- Se as congregações tiverem **área** preenchida, o documento sai agrupado por área; senão, lista única na ordem cadastrada.

- **Modo púlpito** (Mais → Imprimir, ou na aba Dirigentes): leitura no tablet em letra bem grande, **um item por vez**, na mesma ordem do documento (Diretoria, congregações, departamentos, promoções). Toque à direita ou ◀ ▶ para avançar e voltar; também arrastar para o lado e as setas do teclado. ✕ ou Esc fecha.
- **Área Administrativa:** seção própria no documento, logo depois da Diretoria Geral (Diretor Financeiro, Secretária Administrativa, Secretário de Expediente, 1ª e 2ª Tesoureira, Assistente de Tesouraria e Zelador). Os líderes se escolhem na aba Departamentos, como os demais.
- **Avisos que não atrapalham:** um aviso por vez, embaixo (no celular acima das abas, no tablet no canto), e some ao trocar de aba. No Decidir em sequência o Desfazer fica logo abaixo do contador. Imprimir mostra "Abrindo a impressão…"; colocar ou tirar líder de departamento mostra aviso com Desfazer (e avisa quando o nome não está no cadastro de obreiros).
- **Mover dirigente pergunta antes:** escolher na vaga alguém que já está (ou aguarda decisão) em outra congregação abre "Mover dirigente?", avisando qual congregação vai ficar vaga. O modo púlpito aberto pela aba Dirigentes começa na 1ª congregação (com "Anterior" dá para voltar à Diretoria).
- **Aguenta estresse:** testado com toques em rajada, 500 toques aleatórios por aparelho, textos gigantes/emojis/código HTML, recarregar no meio da ação, duas abas ao mesmo tempo e 132 congregações com 600 obreiros (cada tela abre em menos de 0,2 s). Alteração feita enquanto o sistema recarrega é enviada na hora; diálogo não abre duas vezes; o botão Voltar do celular fecha o diálogo ou o modo púlpito; no Decidir em sequência um toque duplo não decide a congregação seguinte e o Desfazer volta para ela.
- **Tela sempre acesa:** com o sistema aberto, a tela do tablet não apaga sozinha (no app Android, sempre; no navegador, quando o aparelho permite).
- **Testado em 6 aparelhos ao mesmo tempo** (iPad, Galaxy Tab, Galaxy A55, iPhone SE, Pixel 7, Galaxy S24), com testadores automáticos. Ajustes feitos a partir disso:
  - abas com o nome inteiro no tablet e encurtadas no celular pequeno ("Congreg.", "Deptos."); o ano do topo legível no iPad/iPhone;
  - aba Mais e aba Dirigentes em uma coluna no tablet em pé, sem campos espremidos nem nomes quebrando letra por letra; o remanejado mostra "veio de…" embaixo do nome;
  - no Decidir em sequência os botões Fica e Sai ficam sempre no mesmo lugar; o aviso com Desfazer aparece no alto e não cobre botões;
  - filtros quebram a linha em vez de sumir para o lado; lembrete de backup discreto;
  - na vaga, digitar "Pb", "Pr"… procura pelo nome e não oferece criar obreiro com esse nome;
  - impressão conferida em todos os modos (documento final, folha em branco com e sem o atual, Ctrl+P) e nos aparelhos: nome comprido de congregação ou de dirigente quebra a linha sem sair da folha.
- **Lembrete de backup:** o Resumo avisa quando faz mais de 7 dias que você não baixa o arquivo de backup neste aparelho, com o botão "Baixar agora".

## Fechar o ano e começar o próximo
- **Mais → Ano → Fechar este ano**: guarda a lista final no histórico (consultável e imprimível em "Histórico por ano"). Pode ser reaberto se precisar.
- **Começar novo ano**: cria o próximo ano com todas as congregações "Aguardando decisão", mostrando o dirigente do ano anterior ao lado de cada uma. Os líderes de departamento são copiados do ano anterior.

- **Recomeçar as decisões do ano** (Mais → Ano, só com o ano aberto): apaga todas as escolhas do ano e deixa as congregações "Aguardando decisão" de novo. Opcional: voltar os líderes de departamento para os do ano anterior. Pede para digitar **RECOMEÇAR** e faz um backup antes (dá para voltar em Backups). O ano anterior e os obreiros cadastrados não mudam.

## Backup e recuperação
- **Automático:** a cada hora (quando houve alteração), ao abrir e ao fechar o ano. Ficam 90 dias; os manuais ficam para sempre.
- **Mais → Histórico de alterações:** mostra quem alterou, o quê e quando. **Desfazer** volta aquele registro como era antes.
- **Mais → Backups → Restaurar:** volta todos os dados para o momento do backup (antes, o sistema guarda o estado atual).
- **Baixar arquivo de backup:** salva um `.json` com tudo no seu computador. **Restaurar de arquivo** carrega esse arquivo de volta. Guarde esses arquivos em local seguro: eles contêm os nomes.

## Atualizar o sistema (código)
Toda alteração enviada para a branch `main` é testada (**Actions → Testes**) e publicada (**Actions → Publicar sistema**). O app Android é montado e publicado pela nuvem em **Actions → App Android** (veja abaixo).

Para testar no próprio computador com dados fictícios:
```bash
npm install
npm test            # testes do banco (PostgreSQL embutido), das regras e do acesso por código
npm run test:ui     # testes da tela num navegador real (gera capturas e PDFs em test-results/)
npm run demo        # abre http://localhost:8080 — editor: qualquer e-mail, senha demo1234
```
No Windows, se o Playwright não tiver navegador próprio, use o Chrome instalado:
```powershell
$env:CHROME = "C:\Program Files\Google\Chrome\Application\chrome.exe"; npm run test:ui
```
Os testes de tela tiram capturas no celular, no tablet (em pé e deitado) e no computador.


## Aplicativo no celular e tablet

Link para mandar aos pastores: **https://pretolancer01.github.io/culto-administrativo-itaituba/#instalar**

| Aparelho | O que acontece |
|---|---|
| Android | Botão para baixar o **CultoAdministrativo.apk** (versão mais nova das *Releases*). Depois é só instalar. |
| iPhone / iPad | Passo a passo do Safari: Compartilhar → **Adicionar à Tela de Início**. |
| Computador | Botão “Instalar neste computador” (Chrome/Edge) e o link para abrir no celular. |

- O app Android abre o sistema publicado: **as telas se atualizam sozinhas** a cada publicação, sem baixar nada.
- Quando o próprio app muda (pasta `android/`), o GitHub Actions (**App Android**) monta, assina e publica uma versão nova. O app avisa “Saiu uma versão nova” com o botão **Atualizar**; também dá para procurar em **Mais → Aplicativo**.
- No app, **Imprimir** usa a impressão do Android (dá para salvar em PDF) e o backup abre “Salvar ou enviar”.

### Assinatura do app (uma vez só)

O APK é assinado com uma chave que **nunca** vai para o repositório. Ela fica no computador do administrador (pasta *Documentos › Culto Administrativo - chave do app*) e no segredo **`CULTO_CHAVE_PEM`** do GitHub (*Settings › Secrets and variables › Actions*). O certificado público fica em `assinatura/certificado-culto.pem`; o workflow confere se a chave combina com ele.

> Guarde uma cópia da chave em lugar seguro: sem ela, uma versão nova não instala por cima e cada pessoa teria de desinstalar o app.

## Estrutura
```
index.html, css/, js/         tela do sistema
js/logic.js                   regras (Fica/Vaga, obreiros, resumo, cargos)
img/                          logo e ícones
js/store.js                   sincronização e fila offline
js/print.js, css/print.css    documento final e folha em branco
supabase/schema.sql           banco: tabelas, regras, segurança, auditoria, backups
tests/                        testes automáticos
.github/workflows/            testes, publicação e versões
```

## Pendências a confirmar
- Composição de departamentos sem líder definido (aparecem como "a definir").
