import { jsPDF } from 'jspdf';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface ContractPdfData {
  cliente_nome: string;
  cliente_cpf_cnpj: string;
  cliente_tipo_doc: string;
  cliente_telefone?: string;
  endereco_completo: string;
  veiculo_marca: string;
  veiculo_modelo: string;
  veiculo_ano: string | number;
  veiculo_placa: string;
  valor_veiculo_formatted: string;
  valor_diaria_formatted: string;
  valor_total_formatted: string;
  valor_caucao_formatted: string;
  valor_caucao_extenso: string;
  data_locacao_formatted: string;
  data_entrega_formatted: string;
  data_atual_formatted: string;
  observacoes?: string;
}

function sanitizeFilePart(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function normalizePhoneBR(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export function buildContractPdf(data: ContractPdfData): {
  blob: Blob;
  file: File;
  filename: string;
  base64: string;
} {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const marginTop = 16;
  const marginBottom = 18;
  const maxWidth = pageWidth - marginX * 2;
  let y = marginTop;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - marginBottom) {
      doc.addPage();
      y = marginTop;
    }
  };

  const addCenteredTitle = (text: string, fontSize = 13, spaceAfter = 4) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, maxWidth);
    const lineHeight = fontSize * 0.45;
    ensureSpace(lines.length * lineHeight + spaceAfter);
    lines.forEach((line: string) => {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += lineHeight;
    });
    y += spaceAfter;
  };

  const addHeading = (text: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    ensureSpace(10);
    y += 2;
    doc.text(text, marginX, y);
    y += 5;
  };

  const addParagraph = (text: string, options?: { bold?: boolean; fontSize?: number; spaceAfter?: number }) => {
    const fontSize = options?.fontSize ?? 9.5;
    const spaceAfter = options?.spaceAfter ?? 2.6;
    doc.setFont('helvetica', options?.bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, maxWidth);
    const lineHeight = fontSize * 0.44;
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      doc.text(line, marginX, y);
      y += lineHeight;
    }
    y += spaceAfter;
  };

  const addSignatureBlock = (title: string, subtitleLines: string[]) => {
    const blockHeight = 16 + subtitleLines.length * 4.5;
    ensureSpace(blockHeight);
    y += 8;
    const lineW = 86;
    const x1 = (pageWidth - lineW) / 2;
    doc.setDrawColor(0);
    doc.setLineWidth(0.3);
    doc.line(x1, y, x1 + lineW, y);
    y += 4.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(title, pageWidth / 2, y, { align: 'center' });
    y += 4.2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    subtitleLines.forEach((line) => {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += 4;
    });
    y += 3;
  };

  // Cabeçalho
  addCenteredTitle('Oliveira Veículos', 15, 1.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Av. Campo Grande, 707 - Centro, Naviraí - MS, 79947-033', pageWidth / 2, y, { align: 'center' });
  y += 7;
  addCenteredTitle('CONTRATO DE LOCAÇÃO DE VEÍCULO', 12.5, 4);

  // Qualificação das partes
  addParagraph(
    'Entre: a pessoa jurídica L DOS SANTOS DE OLIVEIRA LTDA, inscrita sob o CNPJ n.º 17.909.442/0001-58, com sede em Av. Campo Grande, 707 - Centro, neste ato representada, conforme poderes especialmente conferidos, por: João Roberto dos Santos de Oliveira, na qualidade de Administrador, CPF n.º 008.714.291-01, carteira de identidade n.º 1447272, doravante denominada LOCADORA, e:'
  );

  addParagraph(
    `${data.cliente_nome || '[Nome do Cliente]'}, ${data.cliente_tipo_doc || 'CPF'} n.º ${data.cliente_cpf_cnpj || '[CPF/CNPJ]'}, residente em: ${data.endereco_completo || '[Endereço]'}, doravante denominado LOCATÁRIO.`
  );

  addParagraph(
    'As partes acima identificadas têm entre si justo e acertado o presente contrato de locação de veículo, ficando desde já aceito nas cláusulas e condições abaixo descritas.'
  );

  // Cláusula 1
  addHeading('CLÁUSULA 1ª – DO OBJETO');
  addParagraph('Por meio deste contrato, que firmam entre si a LOCADORA e o LOCATÁRIO, regula-se a locação do veículo:');
  addParagraph(
    `${data.veiculo_marca || '[Marca]'} ${data.veiculo_modelo || '[Modelo]'} ano ${data.veiculo_ano || '[Ano]'}`,
    { bold: true }
  );
  addParagraph(
    `Com placa ${data.veiculo_placa || '[Placa]'}, e com o valor de mercado aproximado em ${data.valor_veiculo_formatted || '[Valor]'}.`
  );
  addParagraph(
    'Parágrafo único. O presente contrato é acompanhado de um laudo de vistoria, que descreve o veículo e o seu estado de conservação no momento em que o mesmo foi entregue ao LOCATÁRIO.'
  );

  // Cláusula 2
  addHeading('CLÁUSULA 2ª – DO VALOR DO ALUGUEL');
  addParagraph(
    `O valor da diária do aluguel, livremente ajustado pelas partes, é de ${data.valor_diaria_formatted || '[Valor da Diária]'}. O valor total da locação é de ${data.valor_total_formatted || '[Valor Total]'} para o período estabelecido.`
  );
  addParagraph(
    '§ 1º. O LOCATÁRIO deverá efetuar o pagamento do valor acordado, por meio de pix, utilizando a chave 17909442000158, ou em espécie, ou cartão.'
  );
  addParagraph(
    '§ 2º. Em caso de atraso no pagamento do aluguel, será aplicada multa de 5% (cinco por cento), sobre o valor devido, bem como juros de mora de 3% (três por cento) ao mês, mais correção monetária, apurada conforme variação do IGP-M no período.'
  );
  addParagraph(
    '§ 3º. O LOCATÁRIO, não vindo a efetuar o pagamento do aluguel por um período de atraso superior à 7 (sete) dias, fica sujeito a ter a posse do veículo configurada como Apropriação Indébita, implicando também a possibilidade de adoção de medidas judiciais, inclusive a Busca e Apreensão do veículo e/ou lavratura de Boletim de Ocorrência, cabendo ao LOCATÁRIO ressarcir a LOCADORA das despesas oriundas da retenção indevida do bem, arcando ainda com as despesas judiciais e/ou extrajudiciais que a LOCADORA venha a ter para efetuar a busca, apreensão e efetiva reintegração da posse do veículo.'
  );
  addParagraph('§ 4º. Será de responsabilidade do LOCATÁRIO as despesas referentes à utilização do veículo.');
  addParagraph(
    '§ 5º. O valor do aluguel firmado neste contrato será reajustado a cada 12 (doze) meses, tendo como base o índice IGP. Em caso de falta deste índice, o reajuste do valor da locação terá por base a média da variação dos índices inflacionários do ano corrente ao da execução da locação.'
  );

  // Cláusula 3
  addHeading('CLÁUSULA 3ª – DO PRAZO DO ALUGUEL');
  addParagraph(
    `O prazo de locação do referido veículo é de ${data.data_locacao_formatted || '[Data Início]'} a ${data.data_entrega_formatted || '[Data Fim]'}.`
  );
  addParagraph(
    '§ 1º. Ao final do prazo estipulado, caso as partes permaneçam inertes, a locação prorrogar-se-á automaticamente por tempo indeterminado.'
  );
  addParagraph(
    `§ 2º. Caso a LOCADORA não queira prorrogar a locação ao terminar o prazo estipulado neste contrato, e o referido veículo não for devolvido, será cobrado o valor do aluguel proporcional aos dias de atraso acumulado de multa diária de ${data.valor_diaria_formatted || '[Valor da Diária]'}.`
  );
  addParagraph(
    '§ 3º. Finda a locação, o LOCATÁRIO deverá devolver o veículo nas mesmas condições em que recebeu, salvo os desgastes decorrentes do uso normal, sob pena de indenização por perdas e danos a ser apurada.'
  );

  // Cláusula 4
  addHeading('CLÁUSULA 4ª – DO COMBUSTÍVEL');
  addParagraph(
    'O veículo será entregue ao LOCATÁRIO com um tanque de combustível completo, e sua quantidade será marcada no laudo de vistoria no momento da retirada.'
  );
  addParagraph('§ 1º. Ao final do prazo estipulado, o LOCATÁRIO deverá devolver o veículo à LOCADORA com o tanque de combustível completo.');
  addParagraph(
    '§ 2º. Caso não ocorra o cumprimento do parágrafo anterior, será cobrado o valor correspondente a leitura do marcador em oitavos, com base em tabela própria, e o valor do litro será informado no momento da retirada pela LOCADORA.'
  );
  addParagraph(
    '§ 3º. Caso seja constatado a utilização de combustível adulterado, o LOCATÁRIO responderá pelo mesmo e pelos danos decorrentes de tal utilização.'
  );
  addParagraph(
    '§ 4º. Fica desde já acordado que o LOCATÁRIO não terá direito a ressarcimento caso devolva o veículo com uma quantidade de combustível superior a que recebeu.'
  );

  // Cláusula 5
  addHeading('CLÁUSULA 5ª – DA LIMPEZA');
  addParagraph(
    'O veículo será entregue ao LOCATÁRIO limpo e deverá ser devolvido à LOCADORA nas mesmas condições higiênicas que foi retirado.'
  );
  addParagraph(
    '§ 1º. Caso o veículo seja devolvido sujo, interna ou externamente, será cobrada uma taxa de lavagem simples ou especial, dependendo do estado do veículo na devolução.'
  );
  addParagraph(
    '§ 2º. Caso haja a necessidade de lavagem especial, será cobrada, além da taxa de lavagem, o valor mínimo de (uma) diária de locação, ou quantas diárias forem necessárias até a disponibilização do veículo para locação, limitado a 5 (cinco) diárias do veículo com base na tarifa vigente.'
  );

  // Cláusula 6
  addHeading('CLÁUSULA 6ª – DA UTILIZAÇÃO');
  addParagraph(
    '§ 1º. Deverá também o LOCATÁRIO utilizar o veículo alugado sempre de acordo com os regulamentos estabelecidos pelo Conselho Nacional de Trânsito (CONTRAN) e pelo Departamento Estadual de Trânsito (DETRAN).'
  );
  addParagraph(
    '§ 2º. A utilização do veículo de forma diferente do descrito acima estará sujeita à cobrança de multa, assim como poderá a LOCADORA dar por rescindido o presente contrato independente de qualquer notificação, e sem maiores formalidades poderá também proceder com o recolhimento do veículo sem que seja ensejada qualquer pretensão para ação indenizatória, reparatória ou compensatória pelo LOCATÁRIO.'
  );
  addParagraph('§ 3º. Qualquer modificação no veículo só poderá ser feita com a autorização expressa da LOCADORA.');
  addParagraph(
    '§ 4º. O LOCATÁRIO declara estar ciente que quaisquer danos causados, materiais ou pessoais, decorrente da utilização do veículo ora locado, será de sua responsabilidade.'
  );

  // Cláusula 7
  addHeading('CLÁUSULA 7ª – RESTRIÇÃO TERRITORIAL');
  addParagraph(
    'O LOCATÁRIO se compromete a utilizar o veículo exclusivamente dentro do território nacional brasileiro, sendo expressamente proibida sua saída para qualquer outro país. O descumprimento desta cláusula implicará em multa de R$ 280,00 (duzentos e oitenta reais) e rescisão imediata do presente contrato, sem prejuízo das demais medidas legais cabíveis.'
  );

  // Cláusula 8
  addHeading('CLÁUSULA 8ª – DAS MULTAS E INFRAÇÕES');
  addParagraph(
    'As multas ou quaisquer outras infrações às leis de trânsito, cometidas durante o período da locação do veículo, serão de responsabilidade do LOCATÁRIO, devendo ser liquidadas quando da notificação pelos órgãos competentes ou no final do contrato, o que ocorrer primeiro.'
  );
  addParagraph(
    '§ 1º. Em caso de apreensão do veículo, serão cobradas do LOCATÁRIO todas as despesas de serviço dos profissionais envolvidos para liberação do veículo alugado, assim como todas as taxas cobradas pelos órgãos competentes, e também quantas diárias forem necessárias até a disponibilização do veículo para locação.'
  );
  addParagraph(
    '§ 2º. O LOCATÁRIO declara-se ciente e concorda que se ocorrer qualquer multa ou infração de trânsito durante a vigência deste contrato, seu nome poderá ser indicado pela LOCADORA junto ao Órgão de Trânsito autuante, na qualidade de condutor do veículo, tendo assim a pontuação recebida transferida para sua carteira de habilitação.'
  );
  addParagraph(
    '§ 3º. A LOCADORA poderá preencher os dados relativos à "apresentação do Condutor", previsto na Resolução 404/12 do CONTRAN, caso tenha sido lavrada autuação por infrações de trânsito enquanto o veículo esteve em posse e responsabilidade do LOCATÁRIO, situação na qual a LOCADORA apresentará para o Órgão de Trânsito competente a cópia do presente contrato celebrado com o LOCATÁRIO.'
  );
  addParagraph(
    '§ 4º. Descabe qualquer discussão sobre a procedência ou improcedência das infrações de trânsito aplicadas, e poderá o LOCATÁRIO, a seu critério e às suas expensas, recorrer das multas, junto ao Órgão de Trânsito competente, o que não o eximirá do pagamento do valor da multa, mas lhe dará o direito ao reembolso, caso o recurso seja julgado procedente.'
  );

  // Cláusula 9
  addHeading('CLÁUSULA 9ª – DA VEDAÇÃO À SUBLOCAÇÃO E EMPRÉSTIMO DO VEÍCULO');
  addParagraph(
    'Será permitido o uso do veículo objeto do presente contrato, apenas pelo LOCATÁRIO, sendo vedada, no todo ou em parte, a sublocação, transferência, empréstimo, comodato ou cessão da locação, seja a qualquer título, sem expressa anuência da LOCADORA, sob pena de imediata rescisão, aplicação de multa e de demais penalidades contratuais e legais cabíveis.'
  );
  addParagraph(
    'Parágrafo único. Ocorrendo a utilização do veículo por terceiros com a concordância do LOCATÁRIO, este se responsabilizará por qualquer ação civil ou criminal que referida utilização possa gerar, isentando assim a LOCADORA de qualquer responsabilidade, ou ônus.'
  );

  // Cláusula 10
  addHeading('CLÁUSULA 10ª – DA MANUTENÇÃO');
  addParagraph(
    'A manutenção do veículo, referente a troca das peças oriundas do desgaste natural de sua utilização, é de responsabilidade do LOCATÁRIO, sem ônus para a LOCADORA.'
  );
  addParagraph(
    'Parágrafo único. Se durante o período da manutenção o LOCATÁRIO não dispor do bem, ou de outro de categoria igual ou similar, terá desconto no aluguel, proporcional ao período de manutenção.'
  );

  // Cláusula 11
  addHeading('CLÁUSULA 11ª – DA UTILIZAÇÃO DO SEGURO');
  addParagraph(
    'Ocorrendo a necessidade da utilização do seguro veicular, registrado em nome da LOCADORA, devido à perda, extravio, furto, roubo, destruição parcial ou total, ou colisão do veículo por ora locado, fica desde já estipulada indenização devida pelo LOCATÁRIO que deverá, para efeito de cobertura do valor da franquia do seguro veicular, pagar à LOCADORA o valor correspondente a 10% da tabela FIPE do veículo no dia.'
  );
  addParagraph(
    'Parágrafo único. O LOCATÁRIO declara estar ciente de que a locação foi realizada sem a contratação de seguro veicular, assumindo, assim, total responsabilidade civil e material por quaisquer danos, perdas, furtos, roubos, destruição, sinistros ou acidentes ocorridos com o veículo durante o período de vigência deste contrato, obrigando-se a ressarcir integralmente a LOCADORA em todas essas situações, isentando-a de quaisquer ônus, indenizações ou coberturas decorrentes da ausência de seguro.'
  );
  y += 3;
  addParagraph('ASS. ____________________________________________________________', { spaceAfter: 4 });

  // Cláusula 12
  addHeading('CLÁUSULA 12ª – DOS DEVERES DO LOCATÁRIO');
  addParagraph('Sem prejuízo de outras disposições deste contrato, constituem obrigações do LOCATÁRIO:');
  addParagraph('I – pagar o aluguel e os encargos da locação, legal ou contratualmente exigíveis, no prazo estipulado;');
  addParagraph('II – usar o veículo como foi convencionado, de acordo com a sua natureza e com o objetivo a que se destina;');
  addParagraph('III – cuidar e zelar do veículo como se fosse sua propriedade;');
  addParagraph(
    'IV – restituir o veículo, no final da locação, no estado em que o recebeu, conforme o laudo de vistoria, salvo as deteriorações decorrentes do seu uso normal;'
  );
  addParagraph(
    'V – levar imediatamente ao conhecimento da LOCADORA o surgimento de qualquer dano, ou ocorrência, cuja reparação, e ou indenização, a esta enquadre;'
  );
  addParagraph('VI – reparar rapidamente os danos sob sua responsabilidade;');
  addParagraph('VII – não modificar a forma interna ou externa do veículo sem o consentimento prévio e por escrito da LOCADORA.');

  // Cláusula 13
  addHeading('CLÁUSULA 13ª – DOS DEVERES DA LOCADORA');
  addParagraph('Sem prejuízo de outras disposições deste contrato, constituem obrigações da LOCADORA:');
  addParagraph('I – entregar ao LOCATÁRIO o veículo alugado em estado de servir ao uso a que se destina;');
  addParagraph('II – ser integralmente responsável pelos problemas, defeitos e vícios anteriores à locação.');

  // Cláusula 14
  addHeading('CLÁUSULA 14ª – DA GARANTIA');
  addParagraph(
    `O cumprimento das obrigações previstas neste contrato, inclusive o pagamento pontual do aluguel, estará garantido por caução dada em dinheiro, perfazendo o montante de ${data.valor_caucao_formatted} ${data.valor_caucao_extenso}, entregue à LOCADORA no ato de assinatura deste contrato.`
  );
  addParagraph(
    '§ 1º. Ao final da locação, tendo sido todas as obrigações devidamente cumpridas, o LOCATÁRIO estará autorizado a levantar a respectiva soma.'
  );
  addParagraph('§ 2º. A critério das partes, o valor dado como caução poderá ser revertido para o pagamento de aluguéis devidos.');

  // Cláusula 15
  addHeading('CLÁUSULA 15ª – DA RESCISÃO');
  addParagraph('As partes poderão rescindir o contrato unilateralmente, sem apresentação de justificativa.');
  addParagraph(
    'Parágrafo único. Em cumprimento ao princípio da boa-fé, as partes se comprometem a informar uma à outra qualquer fato que possa porventura intervir na relação jurídica formalizada através do presente contrato.'
  );

  // Cláusula 16
  addHeading('CLÁUSULA 16ª – DAS PENALIDADES');
  addParagraph(
    'A parte que violar as obrigações previstas neste contrato se sujeitará ao pagamento de indenização e ressarcimento pelas perdas, danos, lucros cessantes, danos indiretos e quaisquer outros prejuízos patrimoniais ou morais percebidos pela outra parte em decorrência deste descumprimento, sem prejuízo de demais penalidades legais ou contratuais cabíveis.'
  );
  addParagraph('§ 1º. Caso ocorra uma violação, este contrato poderá ser rescindido de pleno direito pela parte prejudicada, sem a necessidade aviso prévio.');
  addParagraph(
    '§ 2º. Ocorrendo uma tolerância de uma das partes em relação ao descumprimento das cláusulas contidas neste instrumento não se configura em renúncia ou alteração da norma infringida.'
  );

  // Cláusula 17
  addHeading('CLÁUSULA 17ª – DO FORO');
  addParagraph('Fica desde já eleito o foro da comarca de Naviraí para serem resolvidas eventuais pendências decorrentes deste contrato.');
  addParagraph('Por estarem assim certos e ajustados, firmam os signatários este instrumento em 02 (duas) vias de igual teor e forma.');

  if (data.observacoes) {
    addHeading('OBSERVAÇÕES');
    addParagraph(data.observacoes);
  }

  // Assinaturas do contrato
  ensureSpace(65);
  y += 6;
  addParagraph(`Naviraí, ${data.data_atual_formatted || '[Data Atual]'}`, { spaceAfter: 4 });
  addSignatureBlock('LOCADORA', [
    'João Roberto dos Santos de Oliveira',
    'neste ato representando a pessoa jurídica',
    'L dos Santos de Oliveira Ltda',
  ]);
  addSignatureBlock('LOCATÁRIO', [data.cliente_nome || '']);

  // Nova página: Termo de Ciência sobre Câmeras
  doc.addPage();
  y = marginTop;
  addCenteredTitle('TERMO DE CIÊNCIA SOBRE O USO DE CÂMERAS DE MONITORAMENTO VEICULAR', 11.5, 5);

  const tableRows: Array<[string, string]> = [
    ['EMPRESA:', 'L DOS SANTOS DE OLIVEIRA LTDA (Oliveira Veículos)'],
    ['CNPJ:', '17.909.442/0001-58'],
    ['MOTORISTA / LOCATÁRIO:', data.cliente_nome || ''],
    [`${data.cliente_tipo_doc || 'CPF'}:`, data.cliente_cpf_cnpj || ''],
    ['PLACA DO VEÍCULO:', `${data.veiculo_placa || ''} (${data.veiculo_marca || ''} ${data.veiculo_modelo || ''})`.trim()],
  ];

  const col1W = 52;
  const col2W = maxWidth - col1W;
  doc.setDrawColor(0);
  doc.setLineWidth(0.25);
  tableRows.forEach(([label, val]) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const valLines = doc.splitTextToSize(val, col2W - 4);
    const rowH = Math.max(7, valLines.length * 4.2 + 3);
    ensureSpace(rowH);
    doc.rect(marginX, y, col1W, rowH);
    doc.rect(marginX + col1W, y, col2W, rowH);
    doc.setFont('helvetica', 'bold');
    doc.text(label, marginX + 2, y + 4.8);
    doc.setFont('helvetica', 'normal');
    doc.text(valLines, marginX + col1W + 2, y + 4.8);
    y += rowH;
  });
  y += 5;

  addHeading('1. DA CIÊNCIA DO MONITORAMENTO');
  addParagraph(
    'Declaro estar ciente de que o veículo utilizado para o desempenho das minhas atividades profissionais ou locação está equipado com sistema de monitoramento por câmeras, podendo realizar captação e gravação de imagens do ambiente interno da cabine e da área externa do veículo, conforme a configuração dos equipamentos instalados.'
  );

  addHeading('2. DA FINALIDADE DO MONITORAMENTO');
  addParagraph('Estou ciente de que o sistema de videomonitoramento tem como objetivos:', { spaceAfter: 1.5 });
  [
    '• Promover maior segurança durante as viagens e atividades profissionais;',
    '• Prevenir acidentes e identificar situações de risco;',
    '• Proteger o patrimônio da empresa, dos motoristas e de terceiros;',
    '• Acompanhar as condições de condução do veículo;',
    '• Auxiliar na apuração de ocorrências e incidentes;',
    '• Contribuir para a melhoria da operação e da segurança no trânsito.',
  ].forEach((item) => addParagraph(item, { spaceAfter: 1.2 }));

  addHeading('3. DO TRATAMENTO DAS IMAGENS');
  addParagraph(
    'Estou ciente de que as imagens captadas poderão ser transmitidas e armazenadas em plataforma de monitoramento, com acesso restrito às pessoas autorizadas pela empresa, sendo utilizadas exclusivamente para finalidades legítimas relacionadas à segurança, à gestão da frota e às atividades profissionais, observando a legislação aplicável, especialmente a Lei Geral de Proteção de Dados Pessoais (LGPD – Lei nº 13.709/2018).'
  );

  addHeading('4. DA DECLARAÇÃO DE CIÊNCIA');
  addParagraph(
    'Declaro que recebi as informações sobre a existência e a finalidade do sistema de videomonitoramento instalado no veículo que utilizo, tive oportunidade de esclarecer minhas dúvidas e estou ciente de que poderei ser filmado durante a utilização do veículo.'
  );
  addParagraph('Por estar ciente das informações acima, assino o presente documento.');
  addParagraph(`LOCAL E DATA: Naviraí - MS, ${data.data_atual_formatted || '____/____/________'}`, { bold: true, spaceAfter: 4 });

  addSignatureBlock('ASSINATURA DO MOTORISTA / LOCATÁRIO', [data.cliente_nome || '']);
  addSignatureBlock('ASSINATURA DO REPRESENTANTE DA EMPRESA', ['L dos Santos de Oliveira Ltda']);

  addParagraph(
    'Observação: Este termo registra a ciência do motorista e não substitui a avaliação da base legal e das demais obrigações aplicáveis ao tratamento de imagens e, quando houver, áudio, nos termos da LGPD. Recomenda-se validação pelo departamento jurídico da empresa.',
    { fontSize: 8, spaceAfter: 0 }
  );

  // Rodapé com numeração de páginas
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(`Oliveira Veículos — Página ${i} de ${totalPages}`, pageWidth / 2, pageHeight - 8, { align: 'center' });
    doc.setTextColor(0);
  }

  const clientPart = sanitizeFilePart(data.cliente_nome || 'Cliente');
  const platePart = sanitizeFilePart(data.veiculo_placa || 'Veiculo');
  const filename = `Contrato_${clientPart}_${platePart}.pdf`;
  const blob = doc.output('blob');
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;
  const file = new File([blob], filename, { type: 'application/pdf' });

  return { blob, file, filename, base64 };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1500);
}

async function saveAndShareNativePdf(
  base64: string,
  filename: string,
  title: string,
  text: string
): Promise<'shared' | 'cancelled'> {
  const written = await Filesystem.writeFile({
    path: filename,
    data: base64,
    directory: Directory.Cache,
  });
  try {
    await Share.share({
      title,
      text,
      url: written.uri,
      dialogTitle: 'Enviar contrato PDF',
    });
    return 'shared';
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/cancel/i.test(msg)) return 'cancelled';
    throw err;
  }
}

export async function downloadContractPdf(data: ContractPdfData): Promise<string> {
  const { blob, filename, base64 } = buildContractPdf(data);
  if (Capacitor.isNativePlatform()) {
    await saveAndShareNativePdf(
      base64,
      filename,
      `Contrato - ${data.cliente_nome}`,
      `Contrato de locação ${data.veiculo_marca} ${data.veiculo_modelo} (${data.veiculo_placa})`
    );
    return filename;
  }
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function shareContractPdfToWhatsApp(
  data: ContractPdfData
): Promise<'shared' | 'downloaded_and_whatsapp' | 'cancelled'> {
  const { blob, file, filename, base64 } = buildContractPdf(data);
  const caption = `Olá ${data.cliente_nome}! Segue o contrato de locação do veículo ${data.veiculo_marca} ${data.veiculo_modelo} (${data.veiculo_placa}) — Oliveira Veículos.`;

  if (Capacitor.isNativePlatform()) {
    return saveAndShareNativePdf(base64, filename, `Contrato - ${data.cliente_nome}`, caption);
  }

  const nav = navigator as Navigator & {
    canShare?: (shareData?: ShareData) => boolean;
  };

  if (typeof nav.share === 'function') {
    const canShareFiles = typeof nav.canShare === 'function' ? nav.canShare({ files: [file] }) : false;
    if (canShareFiles) {
      try {
        await nav.share({
          files: [file],
          title: `Contrato - ${data.cliente_nome}`,
          text: caption,
        });
        return 'shared';
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Continua para o fallback de download + WhatsApp
      }
    }
  }

  // Fallback universal (desktop ou navegadores sem Web Share de arquivos):
  // baixa o PDF real e abre o WhatsApp no número do cliente (se cadastrado).
  triggerBlobDownload(blob, filename);
  const phone = normalizePhoneBR(data.cliente_telefone);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(caption)}`
    : `https://wa.me/?text=${encodeURIComponent(caption)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
  return 'downloaded_and_whatsapp';
}
