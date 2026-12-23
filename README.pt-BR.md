<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/src/assets/logo-dark.svg">
    <img alt="ChatClerk" src="web/src/assets/logo.svg" width="320">
  </picture>
</h1>

[English](README.md) · **Português (Brasil)**

Atendente de WhatsApp open source que roda na sua máquina, responde com o Claude ou o Gemini e chama uma pessoa quando não sabe.

- Conecta por QR Code, como o WhatsApp Web.
- Responde só com base no que você escreve no painel.
- Avisa a equipe quando falta informação ou o cliente pede uma pessoa, escolhendo quem avisar pelo grupo.
- Organiza as conversas em grupos, como unidades ou setores, para cada pessoa ver primeiro as suas.
- Cala-se quando alguém da equipe responde, pelo painel ou pelo celular.
- Lista as perguntas que não soube responder, para você adicionar ao Conhecimento.
- Entende imagens e, com um serviço de transcrição, áudios.
- Envia texto, imagens e mensagens de voz pelo painel.
- Permite trocar entre Claude e Gemini pelo painel.
- Mostra o consumo da IA, no total, por modelo e por conversa, na moeda que você escolher, com limite diário opcional.
- Começa desligado e tem modo de teste para números escolhidos.

> [!WARNING]
> **O ChatClerk não usa a API oficial.** Isso viola os termos do WhatsApp, e o número pode ser banido. Use um número separado, nunca o principal da empresa, e não faça disparos. Projeto sem vínculo com WhatsApp, Meta, Anthropic ou Google.

## Instalar

```sh
git clone https://github.com/dougbrunos/ChatClerk.git
cd ChatClerk
cp .env.example .env
chmod 600 .env   # só o seu usuário pode ler
```

Abra o `.env` e defina `DASHBOARD_PASSWORD`, com pelo menos 8 caracteres. Sem ela, o ChatClerk não inicia.

### Com Docker

```sh
docker compose up -d --build
docker compose exec chatclerk claude auth login   # só para usar o Claude sem chave de API
```

### Sem Docker (Node 24 ou mais novo)

Para enviar mensagens de voz pelo painel, instale também o [ffmpeg](https://ffmpeg.org/download.html). A imagem do Docker já vem com ele.

```sh
npm ci
npm start
```

Abra <http://localhost:3333>, entre como `admin` e use a senha que você escolheu.

## Primeiros passos

1. Em **Conhecimento**, preencha os tópicos sobre a empresa: horário, endereço, perguntas e respostas. Não precisa saber Markdown; o painel escreve os arquivos.
2. Em **Testar**, converse com ele sem usar o WhatsApp.
3. Leia o QR Code no celular.
4. Em **Ajustes**, comece no modo **Em teste**, só com o seu número. Ligue para todos quando estiver satisfeito.
5. Em **Equipe**, crie grupos para suas unidades ou setores, dizendo quando usar cada um e quem recebe os avisos. O robô organiza as conversas neles. Nomes e descrições vão para a IA; os números dos grupos, não.
6. Também em **Equipe**, dê acesso a quem vai usar o painel.
7. Em **Ajustes**, ative os avisos neste navegador e, se quiser, defina um limite diário de gasto.

Se o número usa o WhatsApp Business, desative nele as mensagens automáticas de saudação e ausência: o ChatClerk as confunde com respostas da equipe e se cala.

## Áudios

Por padrão, o robô não ouve áudio e pede para o cliente escrever. Para entender áudios de graça, sem limite de uso e sem o áudio sair da sua máquina, rode o Whisper junto do ChatClerk (precisa do Docker):

```sh
docker compose up -d whisper
```

Depois, coloque isto no `.env` e reinicie o ChatClerk:

```sh
TRANSCRIPTION_URL=http://localhost:8178/v1   # http://whisper:8000/v1 se o ChatClerk roda no Docker
TRANSCRIPTION_MODEL=Systran/faster-whisper-small
TRANSCRIPTION_LANGUAGE=pt                    # sem isto, detecta o idioma, na metade da velocidade
```

A primeira execução baixa cerca de 1,5 GB e ocupa 4 GB de disco. Em um notebook, conte com mais ou menos metade da duração do áudio em processamento. Serviços pagos no formato da OpenAI também servem, com `TRANSCRIPTION_KEY`; eles recebem o áudio, e o custo não aparece em **Consumo** nem conta no limite diário.

## Escolher a IA

Escolha o modelo em **Ajustes**, no campo **IA que responde**. A troca vale a partir da próxima mensagem e também em **Testar**, para você comparar as respostas antes de atender clientes. Até você escolher, vale o `MODEL` do `.env` ou, sem ele, o Claude Sonnet.

### Gemini

1. Crie uma chave no [Google AI Studio](https://aistudio.google.com/apikey), em um projeto **com faturamento ativo**.
2. Coloque a chave no `.env` como `GEMINI_API_KEY` e reinicie o ChatClerk.

Não atenda clientes no plano gratuito: pelos [termos do Google](https://ai.google.dev/gemini-api/terms), ele pode usar as conversas para melhorar os produtos dele, pessoas podem lê-las, e não se deve enviar dados pessoais. O plano gratuito também não pode ser oferecido a usuários no Espaço Econômico Europeu, na Suíça e no Reino Unido. O ChatClerk pede ao Google que não armazene as conversas.

O Google só informa os tokens, então o ChatClerk calcula o custo com os preços de `src/gemini.ts`. Se o Google mudar os preços, **Consumo** e o limite diário ficam errados até esse arquivo ser atualizado.

### Claude

| | Quando usar |
|---|---|
| **Chave de API** (`ANTHROPIC_API_KEY` no `.env`) | Atendimento de clientes em produção |
| **Assinatura** (login do Claude Code) | Testes e uso próprio |

Os [termos da Anthropic](https://code.claude.com/docs/en/legal-and-compliance) preveem uso individual das assinaturas e pedem chave de API para produtos e serviços. Atender clientes com a assinatura é, no mínimo, zona cinzenta, e a decisão é de quem instala. O login é feito pelo próprio Claude Code; o ChatClerk não lê nem guarda essa credencial.

## Quando o robô não responde

- Está desligado, ou o número não está na lista de teste.
- A conversa está com a equipe. A pausa dura 12 horas, e **Devolver ao robô** a encerra antes. O pedido de atendimento continua marcado até alguém responder ou devolver ao robô.
- O limite diário de gasto foi atingido.
- A mensagem chegou há mais de 10 minutos, com o ChatClerk fora do ar. A conversa fica marcada como "Precisa de atendimento" e a equipe é avisada.
- Já respondeu 20 vezes em uma hora na mesma conversa. Isso evita conversa infinita entre robôs.
- É grupo, status ou canal.

## Acesso ao painel

- **Administradores** fazem tudo. **Atendentes** só leem e respondem conversas. Cada pessoa entra com um usuário e tem um nome, que os clientes veem antes das respostas dela: `*Maria Joaquina* : Olá!`. Mensagens de voz, o usuário `admin` e as respostas pelo celular vão sem nome.
- O usuário `admin` sempre existe, com a senha de `DASHBOARD_PASSWORD`, no `.env`. Trocá-la desconecta todo mundo. Ninguém troca a própria senha: um administrador faz isso em **Equipe**.
- Cinco senhas erradas bloqueiam a entrada daquele usuário por 5 minutos. As sessões duram 30 dias.
- O painel só abre nesta máquina. Para acessar de fora, use uma VPN ou um proxy HTTPS: sem eles, as senhas trafegam desprotegidas.

## Dados e privacidade

Tudo fica em `data/` (no Docker, no volume `dados`): sessão do WhatsApp, conversas, com suas imagens e áudios, e conhecimento. Quem tem essa pasta tem acesso ao seu WhatsApp. As conversas atendidas são enviadas à IA escolhida, da Anthropic ou do Google, para gerar as respostas e ficam guardadas até você apagá-las, uma a uma, no painel. As imagens enviadas pelo painel perdem dados ocultos, como o local da foto. Considere isso na sua política de privacidade (LGPD). Se alguém escolher em **Consumo** uma moeda que não seja o dólar, o ChatClerk busca a cotação no [Frankfurter](https://frankfurter.dev), sem enviar nenhum dado seu.

A IA roda sem nenhuma ferramenta: não acessa arquivos, terminal nem internet. Mesmo assim, trate tudo o que estiver em **Conhecimento** como público, pois um cliente insistente pode extrair o conteúdo.

## Desenvolver

```sh
npm test
npm run check
```

Para programar, use `npm run dev` no lugar do `npm start` e abra <http://localhost:5173>. O painel se atualiza na hora e o servidor reinicia sozinho, reconectando ao WhatsApp a cada vez. Para adicionar componentes do shadcn/ui, use `npx shadcn@latest add <nome> -c web`.

| Arquivo | Papel |
|---|---|
| `src/assistant.ts` | Regras: quando responder, calar e transferir |
| `src/responder.ts` | Prompt e escolha da IA |
| `src/claude.ts`, `src/gemini.ts` | Chamada a cada IA |
| `src/models.ts` | Modelos oferecidos no painel |
| `src/whatsapp.ts` | Conexão com o WhatsApp (Baileys) |
| `src/dashboard.ts` | Servidor do painel |
| `src/auth.ts` | Contas, senhas e sessões |
| `web/` | Painel (React, Tailwind, shadcn/ui) |
| `src/database.ts` | SQLite |

## Licença

[AGPL-3.0](LICENSE). Quem oferecer uma versão modificada como serviço precisa publicar o código.
