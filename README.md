<img width="1480" height="795" alt="Captura de tela 2026-12-10 011809" src="https://github.com/user-attachments/assets/dd23fed0-1108-465a-87f2-bc96106fc538" />


# RotaViva · Ponte SQL → NoSQL

## Descrição do projeto

Sistema em Node.js que migra automaticamente um banco relacional **MySQL** para um banco NoSQL **MongoDB**, com um painel web em HTML para operar tudo sem usar o terminal.

O cenário é uma empresa de entregas em crescimento acelerado, com clientes, veículos, entregas, comprovantes, mensagens e leituras de sensores IoT dos veículos.

## Problematização

Com o crescimento da operação, o banco relacional passa a apresentar limites:

- **Dados não estruturados.** Leituras de sensores e mensagens têm formatos variáveis (`"32.5°C"`, `"-22.90,-43.20"`, `"72%"`) e acabam em colunas de texto, difíceis de consultar.
- **Esquema rígido.** Cada novo tipo de dado exige alterar a tabela (`ALTER TABLE`), o que é lento e arriscado em tabelas grandes.
- **Muitos JOINs.** Para ver tudo sobre um cliente (entregas, comprovantes, mensagens) é preciso juntar várias tabelas.
- **Volume crescente.** Milhões de leituras de sensores pesam em um modelo pensado para escalar na vertical.
- **Migração manual.** Mover os dados para outro banco à mão é trabalhoso e sujeito a erros.

## Solução

Uma ponte automática entre os dois bancos:

1. **Lê o esquema do MySQL** sozinho (tabelas, chaves primárias e chaves estrangeiras).
2. **Planeja** como cada tabela vira documento. Se cada pai tem poucos filhos, os filhos ficam **embutidos** (array dentro do documento do pai). Se tem muitos, a tabela vira uma **coleção separada**, ligada por referência.
3. **Migra** em lotes de 1.000 linhas, transformando textos soltos em dados estruturados.
4. **Valida** comparando a quantidade de registros no MySQL e no MongoDB.
5. **Compara** consultas equivalentes nos dois bancos e demonstra o esquema flexível.

Tudo é feito por um painel web, com um botão que executa o fluxo completo.

## Vantagens

**Do uso do MongoDB neste cenário**
- Esquema flexível: campos novos entram sem alterar tabelas.
- Dados relacionados ficam juntos no mesmo documento, reduzindo JOINs na leitura.
- Adequado a dados semiestruturados, como leituras de sensores.
- Projetado para escalar horizontalmente conforme o volume cresce.

**Da ferramenta**
- Automática: descobre o esquema sozinha e funciona com outros bancos MySQL.
- Decide embutir ou separar conforme o volume, evitando documentos gigantes.
- Sem terminal: configuração, migração e conferência pelo navegador.
- Processa em lotes, sem carregar tudo na memória.
- Repetível: migrar de novo não duplica registros.
- Valida o resultado e mostra o motivo de cada decisão.

Os ganhos de desempenho dependem do volume de dados e da máquina. Com poucos dados, o MySQL pode empatar ou ser mais rápido.

## Linguagens e tecnologias

<div align="center">
<img src="https://skillicons.dev/icons?i=html,css,js,nodejs,express,mysql,mongodb" />
</div>

- **HTML5:** estruturação do painel web, com as abas de conexão, MySQL, migração, MongoDB e comparação.
- **CSS3:** estilização da interface, organização visual, responsividade e tema claro ou escuro automático.
- **JavaScript ES6+:** no navegador, o comportamento do painel, os eventos e a comunicação com o servidor; no servidor, toda a lógica de leitura, planejamento e migração dos dados.
- **Node.js:** ambiente de execução do JavaScript no back-end.
- **NPM:** gerenciamento das dependências e dos scripts do projeto.
- **Express.js:** servidor web e rotas da API REST que ligam o painel aos bancos.
- **MySQL (SQL):** banco relacional de origem. O SQL cria as tabelas e as chaves estrangeiras e consulta os dados.
- **MongoDB:** banco NoSQL de destino, local ou no Atlas. As consultas de agregação contam e comparam os dados migrados.
- **mysql2:** biblioteca de conexão e consultas no MySQL, com parâmetros seguros contra SQL injection.
- **Mongoose:** biblioteca de conexão com o MongoDB.
- **dotenv:** leitura das configurações opcionais do arquivo `.env`.
- **JSON:** formato dos documentos do MongoDB e da comunicação entre o painel e a API.
- **Batch e Shell:** scripts `iniciar.bat` e `iniciar.sh` que instalam as dependências e ligam o sistema sem uso do terminal.

Módulos nativos do Node usados: `fs`, `path`, `url`, `child_process`.

## Como rodar

**Requisitos**
- Node.js 18 ou superior: https://nodejs.org
- MySQL ou MariaDB ligado (ou XAMPP com o MySQL em "Start")
- MongoDB instalado ou uma conta no MongoDB Atlas

**Passos**
1. Descompacte o projeto.
2. Windows: dê dois cliques em `iniciar.bat`. Linux ou macOS: execute `./iniciar.sh`.
3. Na primeira vez, as dependências são instaladas sozinhas e o painel abre em http://localhost:3000.
4. Na aba **Início**, preencha a senha do MySQL e a URI do MongoDB.
5. Clique em **Testar conexões** e depois em **Configurar e migrar tudo**.

**MongoDB Atlas:** em *Connect > Drivers*, copie a URI, troque `<db_password>` pela senha do usuário do banco e libere o seu IP em *Network Access*.

**Atenção:** as tabelas de exemplo são recriadas no banco MySQL informado (padrão `rotaviva`). Use um banco dedicado.

**Se a porta 3000 estiver ocupada:** copie `.env.example` para `.env` e defina `PORT=3001`.

## O que cada arquivo e função faz

### `server.js`
Liga o servidor, entrega o painel e expõe a API.

| Item | Função |
|---|---|
| `wrap` | protege cada rota: se der erro, devolve a mensagem em vez de derrubar o servidor |
| `badRequest`, `connectMongo` | padronizam erros e conectam no MongoDB com mensagem clara |
| `openBrowser` | abre o navegador ao iniciar |
| `/api/config`, `/api/test`, `/api/status` | salvar e testar conexões, estado dos bancos |
| `/api/mysql/setup`, `/tables`, `/rows` | criar o banco, listar tabelas e linhas |
| `/api/plan`, `/api/migrate`, `/api/migrate/status` | planejar, iniciar e acompanhar a migração |
| `/api/mongo/collections`, `/docs` | listar coleções e documentos |
| `/api/bench`, `/api/flex` | comparação de consultas e esquema flexível |

### `lib/config.js`
Guarda as conexões em `data/config.json`.

| Função | O que faz |
|---|---|
| `getConfig` | junta os valores padrão com o que foi salvo |
| `saveConfig` | grava as conexões |
| `mergeIncoming` | mistura o formulário com o existente, mantendo a senha antiga se não for digitada outra |
| `getPublicConfig` | versão enviada à tela, sem senhas |
| `maskUri` | troca a senha da URI do MongoDB por `***` |
| `defaults`, `readSaved` | leem os valores padrão (`.env`) e o arquivo salvo |

### `lib/mysql.js`
Tudo que fala com o MySQL.

| Função | O que faz |
|---|---|
| `introspect` | lê tabelas, colunas, chave primária, chaves estrangeiras e quantidade de linhas |
| `setupDatabase` | cria o banco, recria as tabelas (`schema.sql`) e popula |
| `testConnection` | testa a conexão e se o banco existe |
| `getPool`, `resetPool` | mantêm e reiniciam o conjunto de conexões reaproveitadas |
| `adminConn`, `baseOpts` | conexão sem banco escolhido e opções comuns de conexão |
| `friendlyError` | traduz erros técnicos em mensagens claras |
| `status` | resume a situação do MySQL para o painel |
| `browseRows` | busca linhas de uma tabela, validando o nome antes |

### `lib/planner.js`
| Função | O que faz |
|---|---|
| `buildPlan` | para cada tabela escolhe o pai (prefere a chave estrangeira obrigatória), calcula a média de filhos por pai e decide entre embutir (média até o limite, padrão 100) ou coleção separada. Aplica as escolhas manuais, quebra ciclos e calcula o destino final |
| `fmt` | formata números no plano |

### `lib/migrator.js`
| Função | O que faz |
|---|---|
| `startMigration` | inicia a migração em segundo plano; permite uma por vez |
| `run` | limpa o destino, lê o MySQL em lotes, monta os documentos, grava no MongoDB e valida as contagens |
| `attach` (dentro de `run`) | busca os filhos de um lote de pais e os coloca dentro de cada pai, recursivamente |
| `bump` (dentro de `run`) | atualiza o progresso |
| `getJob` | devolve o andamento e o log |
| `log` | registra uma linha no log |
| `readLastPlan`, `locate` | leem o último plano e dizem onde cada tabela foi parar no MongoDB |

### `lib/mongo.js`
| Função | O que faz |
|---|---|
| `connect`, `testConnection` | conectam e testam o MongoDB |
| `writeDocs` | grava em lote por `_id` (substitui se existir, insere se não), sem duplicar |
| `countNested` | conta itens dentro de arrays aninhados, usada na validação |
| `countDocs`, `listCollections` | contagens e lista de coleções |
| `findDocs`, `findById` | consultas de documentos |
| `aggregate` | executa agregações |
| `pushToArray`, `insertOne` | inserções usadas no esquema flexível |
| `dropCollections` | apaga coleções antes de migrar |
| `col`, `friendlyError` | acesso a uma coleção e mensagens de erro claras |

### `lib/transformers.js`
| Função | O que faz |
|---|---|
| `parseMedida` | transforma `"32.5°C"` em `{ valor, unidade }` e `"-22.9,-43.2"` em `{ lat, lng }` |
| `transformers.leituras_sensores` | aplica `parseMedida` e abre a coluna JSON `atributos` em campos normais do documento |
| `transformRow` | aplica a regra da tabela, se existir |

### `lib/seed.js`
| Função | O que faz |
|---|---|
| `seedDatabase` | gera e insere os dados de exemplo conforme o volume (pequeno, médio ou grande) |
| `insertChunks` | insere em blocos de 2.000 linhas |
| `rng`, `pick`, `int`, `diasAtras` | geração de dados com semente fixa (resultados repetíveis) |

### `lib/demo.js`
| Função | O que faz |
|---|---|
| `runBenchmarks` | compara "perfil do cliente" e "entregas por status" nos dois bancos |
| `runFlex` | insere uma leitura com campos novos nos dois bancos sem `ALTER TABLE` |
| `timeIt`, `median` | medem o tempo (aquecimento e mediana) |
| `connectMongo`, `httpError` | erros com mensagem clara |

### `public/app.js`
| Função | O que faz |
|---|---|
| `api` | chama o servidor e traz a mensagem de erro, se houver |
| `loadPlan` | desenha o plano e permite forçar a estratégia de cada tabela |
| `watchMigration`, `renderJob` | acompanham o andamento e mostram barra, log e validação |
| `loadMysqlTables`, `loadMysqlRows` | aba MySQL |
| `loadMongoCollections`, `loadMongoDocs` | aba MongoDB |
| `side` e botões de comparação | aba Comparar |
| `loadConfig`, `readForm`, `refreshStatus` | formulário de conexões e indicadores dos bancos |
| `showTab`, `setStep`, `toast`, `busy`, `esc` e demais utilitários | navegação, etapas do fluxo automático, avisos, bloqueio de botão e proteção contra HTML malicioso |

### Outros arquivos
| Arquivo | Função |
|---|---|
| `sql/schema.sql` | define as 6 tabelas, as chaves estrangeiras e a coluna JSON `atributos` |
| `iniciar.bat`, `iniciar.sh` | verificam o Node, instalam dependências na primeira vez e ligam o servidor |
| `public/index.html`, `public/style.css` | estrutura e visual do painel |
| `.env.example` | modelo de configuração opcional |

## Estrutura

```
server.js
lib/        config.js  mysql.js  mongo.js  planner.js  migrator.js
            transformers.js  seed.js  demo.js
sql/        schema.sql
public/     index.html  style.css  app.js
iniciar.bat  iniciar.sh  package.json  .env.example
```

## Limitações

- Chaves primárias ou estrangeiras compostas não são embutidas automaticamente (a tabela vira coleção própria).
- Linhas com chave estrangeira nula não entram em arrays embutidos; a validação aponta a diferença.
- A validação compara quantidades, não o conteúdo de cada registro.
- A decisão de embutir usa a média de filhos por pai, não o pior caso.
- É uma migração completa, não uma sincronização contínua.
- O painel escuta apenas em `127.0.0.1` e guarda as credenciais em `data/config.json`, no computador local.

- É uma migração completa, não uma sincronização contínua.
- O painel escuta apenas em `127.0.0.1` e guarda as credenciais em `data/config.json`, no computador local.
