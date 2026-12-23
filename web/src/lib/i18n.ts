import { createContext, useContext } from 'react'
import type { Language } from '../../../src/database.ts'

/** The English text is the key. A text missing here is a type error. */
const PT = {
  'Sections': 'Seções',
  'Back': 'Voltar',
  'Pages': 'Páginas',
  'Take over': 'Assumir',
  'Off': 'Desligado',
  'Testing': 'Em teste',
  'On': 'Ligado',
  'Replies to no one': 'Não responde ninguém',
  'Replies only to the test numbers': 'Responde só os números de teste',
  'Replies to all individual conversations': 'Responde todas as conversas individuais',
  'Who the bot replies to on WhatsApp.': 'Quem o robô responde no WhatsApp.',
  'Connected number': 'Número conectado',
  'To use another number, disconnect this one and scan the QR code again.': 'Para usar outro número, desconecte este e leia o QR Code de novo.',
  'Bot is on': 'Robô ligado',
  'Bot in test mode': 'Robô em teste',
  'Open WhatsApp on the phone': 'Abra o WhatsApp no celular',
  'Tap Linked devices, then Link a device': 'Toque em Aparelhos conectados e em Conectar um aparelho',
  'Point the phone at this code': 'Aponte o celular para este código',
  'Use a separate number, never your company\'s main one.': 'Use um número separado, nunca o principal da empresa.',
  'You can read the history, reply and take over from the bot.': 'Você pode ler o histórico, responder e assumir no lugar do robô.',
  'Test the bot': 'Teste o robô',
  'Nothing here goes to WhatsApp.': 'Nada daqui vai para o WhatsApp.',
  'The bot replies with what is in Knowledge, exactly as it would on WhatsApp.': 'O robô responde com o que está em Conhecimento, como faria no WhatsApp.',
  'Tests also use Claude and count in Usage.': 'Os testes também usam o Claude e contam em Consumo.',
  'The bot is off. In Settings, choose Testing or On.': 'O robô está desligado. Em Ajustes, escolha Em teste ou Ligado.',
  'Loading…': 'Carregando…',
  'Conversations': 'Conversas',
  'Test': 'Testar',
  'Knowledge': 'Conhecimento',
  'Settings': 'Ajustes',
  'Usage': 'Consumo',
  'Today': 'Hoje',
  'Last 7 days': 'Últimos 7 dias',
  'This month': 'Este mês',
  'Calls to Claude': 'Chamadas ao Claude',
  'Average per call': 'Média por chamada',
  'Tokens read': 'Tokens lidos',
  'Tokens written': 'Tokens escritos',
  'Tests, not included above': 'Testes, à parte',
  'Cost': 'Custo',
  'By conversation, this month': 'Por conversa, este mês',
  'Estimates in US dollars. The official bill is in the Anthropic Console.':
    'Estimativas em dólar. A cobrança oficial está no Console da Anthropic.',
  'No API key is set, so ChatClerk uses the Claude account logged in on this machine. On a subscription these amounts are not charged: they show what the same usage would cost through the API.':
    'Não há chave de API, então o ChatClerk usa a conta do Claude conectada nesta máquina. Na assinatura, estes valores não são cobrados: mostram quanto o mesmo consumo custaria pela API.',
  'Every call sends all of Knowledge and the recent messages, so long pages make every reply more expensive.':
    'Cada chamada envia todo o Conhecimento e as mensagens recentes, então páginas longas encarecem todas as respostas.',
  'Nothing recorded yet. Usage counts from this version on.':
    'Nada registrado ainda. O consumo conta a partir desta versão.',
  'Connect WhatsApp': 'Conecte o WhatsApp',
  'QR code to connect WhatsApp': 'QR Code para conectar o WhatsApp',
  'Choose a conversation.': 'Escolha uma conversa.',
  'Messages': 'Mensagens',
  'Reply to the customer': 'Responder ao cliente',
  'Sending…': 'Enviando…',
  'When you reply, here or from your phone, the bot stays quiet in this conversation for 12 hours.':
    'Quando você responde, por aqui ou pelo celular, o robô se cala nessa conversa por 12 horas.',
  'Customer message': 'Mensagem do cliente',
  'Send': 'Enviar',
  'Start over': 'Recomeçar',
  'Replying…': 'Respondendo…',
  'The bot only answers from what is written here. Write as you would explain it to a new colleague.':
    'O robô só responde com o que está escrito aqui. Escreva como explicaria a um colega novo.',
  'New page': 'Nova página',
  'Page name': 'Nome da página',
  'Create page': 'Criar página',
  'A page groups topics on one subject. E.g. Prices and deadlines':
    'Uma página reúne tópicos de um assunto. Ex.: Preços e prazos',
  'Introduction (optional)': 'Introdução (opcional)',
  'Topics': 'Tópicos',
  'Add topic': 'Adicionar tópico',
  'Questions or items': 'Perguntas ou itens',
  'Use them to split the topic: one per question, branch, product...':
    'Use para dividir o tópico: um por pergunta, unidade, produto...',
  'Add question or item': 'Adicionar pergunta ou item',
  'Title': 'Título',
  'What the bot should know': 'O que o robô deve saber',
  'Untitled': 'Sem título',
  'Empty: the bot will call the team': 'Vazio: o robô vai chamar a equipe',
  'Remove': 'Remover',
  'Remove topic': 'Remover tópico',
  'Remove item': 'Remover item',
  'Remove this?': 'Remover?',
  'It is only gone for good after you save.': 'Só some de vez depois que você salvar.',
  'Give every topic and item a title.': 'Dê um título a cada tópico e item.',
  'Save': 'Salvar',
  'Unsaved changes': 'Mudanças não salvas',
  'Saved. It applies from the next message.': 'Salvo. Vale a partir da próxima mensagem.',
  'Bot': 'Robô',
  'Customer': 'Cliente',
  'Team': 'Equipe',
  'Test numbers': 'Números de teste',
  'One per line, with country and area code. E.g. 5549999998888':
    'Um por linha, com DDI e DDD. Ex.: 5549999998888',
  'Number that receives alerts': 'Número que recebe os avisos',
  'Gets a message when someone needs assistance. The bot does not reply to this number, except in test mode if it is on the list.':
    'Recebe uma mensagem quando alguém precisa de atendimento. O robô não responde a esse número, exceto no modo teste, se ele estiver na lista.',
  'Save settings': 'Salvar ajustes',
  'Disconnect WhatsApp': 'Desconectar WhatsApp',
  'Bot is off': 'Robô desligado',
  'Bot is handling it': 'Robô atendendo',
  'Needs assistance': 'Precisa de atendimento',
  'Team is handling it': 'Equipe atendendo',
  'Connecting to WhatsApp…': 'Conectando ao WhatsApp…',
  'WhatsApp not connected': 'WhatsApp não conectado',
  'Session open elsewhere. Close the other one and restart ChatClerk':
    'Sessão aberta em outro lugar. Feche a outra e reinicie o ChatClerk',
  'In test mode, only messages sent by the test numbers to the connected number appear here.':
    'No modo teste, só aparecem as mensagens que os números de teste enviarem para o número conectado.',
  'Messages that arrive from now on appear here.': 'As mensagens que chegarem a partir de agora aparecem aqui.',
  'Return to bot': 'Devolver ao robô',
  'Discard unsaved changes?': 'Descartar as mudanças não salvas?',
  'Settings saved.': 'Ajustes salvos.',
  'Cannot reach ChatClerk. Is it running?': 'Sem contato com o ChatClerk. Ele está rodando?',
  'Connected': 'Conectado',
  'No conversations yet.': 'Nenhuma conversa ainda.',
  'Would call the team': 'Chamaria a equipe',
  'Something went wrong': 'Não deu certo',
  'Cancel': 'Cancelar',
  'Turn the bot on for everyone?': 'Ligar o robô para todos?',
  'It will reply to all individual conversations on this number.':
    'Ele vai responder a todas as conversas individuais deste número.',
  'Turn on': 'Ligar',
  'Disconnect this number?': 'Desconectar este número?',
  'You will need to scan the QR code again.': 'Será preciso ler o QR Code de novo.',
  'Disconnect': 'Desconectar',
  'What you typed will be lost.': 'O que você digitou será perdido.',
  'Discard': 'Descartar',
  'Language': 'Idioma',
  'Write a message as if you were a customer.': 'Escreva uma mensagem como se fosse um cliente.',
}

/** Texts that come from the server: errors and the media labels stored in the history. */
const PT_SERVER: Record<string, string> = {
  'Use digits only, with country and area code. E.g. 5549999998888':
    'Use só dígitos, com DDI e DDD. Ex.: 5549999998888',
  'Invalid file name': 'Nome de arquivo inválido',
  'Invalid data': 'Dados inválidos',
  'Invalid JSON': 'JSON inválido',
  'Not found': 'Não encontrado',
  'Wrong password': 'Senha incorreta',
  'Internal error': 'Erro interno',
  'Conversation not found': 'Conversa não encontrada',
  'WhatsApp disconnected': 'WhatsApp desconectado',
  'Claude finished without a reply': 'Claude terminou sem resposta',
  '[audio]': '[áudio]',
  '[sticker]': '[figurinha]',
  '[location]': '[localização]',
  '[contact]': '[contato]',
  '[contacts]': '[contatos]',
  '[image]': '[imagem]',
  '[video]': '[vídeo]',
  '[document]': '[documento]',
}

export type Text = keyof typeof PT

export const LanguageContext = createContext<Language>('pt')

export function useText() {
  const language = useContext(LanguageContext)
  return {
    language,
    locale: language === 'pt' ? 'pt-BR' : 'en',
    t: (text: Text): string => (language === 'pt' ? PT[text] : text),
    fromServer: (text: string) => (language === 'pt' && PT_SERVER[text]) || text,
    /** Translates only the leading label, as in "[image] caption": the rest was written by people. */
    media: (text: string) => text.replace(/^\[[^\]]+\]/, (label) => (language === 'pt' && PT_SERVER[label]) || label),
  }
}
