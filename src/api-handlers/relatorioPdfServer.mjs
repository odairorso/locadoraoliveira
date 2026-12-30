import { jsPDF } from 'jspdf';
import { formatCurrencyBRL, formatDateBR } from './contractPdfServer.mjs';

export function generateRelatorioPdfBuffer(data) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const maxWidth = pageWidth - marginX * 2;
  let y = 14;

  const ensureSpace = (neededMm) => {
    if (y + neededMm > pageHeight - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Cabeçalho escuro elegante (identidade Dourado/Escuro Oliveira Veículos)
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setFillColor(245, 158, 11); // amber-500
  doc.rect(0, 30, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('OLIVEIRA VEÍCULOS', marginX, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(data.titulo || 'Relatório Gerencial de Fechamento', marginX, 20);
  doc.text(`Período: ${data.periodoLabel}  •  Gerado em: ${data.geradoEm}`, marginX, 26);

  doc.setTextColor(15, 23, 42);
  y = 39;

  // Cards de KPI (4 colunas)
  const kpis = [
    { label: 'RECEBIDO', value: formatCurrencyBRL(data.recebido), color: [16, 185, 129] },
    { label: 'PENDENTE', value: formatCurrencyBRL(data.pendente), color: [245, 158, 11] },
    { label: 'ATRASADO', value: `${data.qtdAtrasadas} (${formatCurrencyBRL(data.valorAtrasado)})`, color: [239, 68, 68] },
    { label: 'SALDO CAIXA', value: formatCurrencyBRL(data.saldoCaixa), color: [59, 130, 246] },
  ];

  const cardGap = 3;
  const cardW = (maxWidth - cardGap * 3) / 4;
  const cardH = 18;
  kpis.forEach((k, idx) => {
    const cx = marginX + idx * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'FD');
    doc.setFillColor(k.color[0], k.color[1], k.color[2]);
    doc.rect(cx, y, cardW, 1.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, cx + 2.5, y + 6.5);
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    const valLines = doc.splitTextToSize(k.value, cardW - 4);
    doc.text(valLines[0] || k.value, cx + 2.5, y + 13.5);
  });
  y += cardH + 6;

  // Resumo secundário
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Locações no período: ${data.qtdLocacoesPeriodo}  |  Seguros: ${formatCurrencyBRL(data.seguros)}  |  Saídas/Manut.: ${formatCurrencyBRL(data.saidas)}  |  Frota: ${data.frota.disponiveis} livres / ${data.frota.locados} locados / ${data.frota.manutencao} manutenção`,
    marginX,
    y
  );
  y += 7;

  const drawSectionTitle = (title) => {
    ensureSpace(14);
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, y, maxWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX + 2.5, y + 4.9);
    y += 10;
  };

  const drawTable = (headers, colWidths, rows) => {
    ensureSpace(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    let x = marginX;
    headers.forEach((h, i) => {
      doc.text(h, x + 1.5, y);
      x += colWidths[i];
    });
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, y, marginX + maxWidth, y);
    y += 4;

    if (!rows.length) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Nenhum registro encontrado.', marginX + 1.5, y);
      y += 6;
      return;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    rows.forEach((row, idx) => {
      ensureSpace(6.5);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y - 3.6, maxWidth, 5.4, 'F');
      }
      let rx = marginX;
      row.forEach((cell, i) => {
        const txt = doc.splitTextToSize(String(cell ?? ''), colWidths[i] - 2.5)[0] || '';
        doc.text(txt, rx + 1.5, y);
        rx += colWidths[i];
      });
      y += 5.4;
    });
    y += 4;
  };

  // 1. Locações Atrasadas
  drawSectionTitle(`1. Locações Atrasadas (${data.atrasadas.length})`);
  drawTable(
    ['#', 'Cliente', 'Celular', 'Placa', 'Venc.', 'Atraso', 'Valor'],
    [12, 54, 30, 22, 22, 16, 26],
    data.atrasadas.map((a) => [
      `#${a.id}`,
      a.cliente_nome,
      a.cliente_celular || '-',
      a.veiculo_placa || '-',
      a.data_entrega,
      `${a.dias_atraso}d`,
      formatCurrencyBRL(a.valor_total),
    ])
  );

  // 2. Carros Mais Locados no Período
  drawSectionTitle(`2. Carros Mais Locados (${data.maisLocados.length})`);
  drawTable(
    ['Veículo', 'Placa', 'Locações', 'Faturado'],
    [90, 30, 26, 36],
    data.maisLocados.map((v) => [
      v.veiculo,
      v.placa,
      String(v.qtd),
      formatCurrencyBRL(v.faturado),
    ])
  );

  // 3. Carros Parados (Disponíveis / Sem locação no período)
  drawSectionTitle(`3. Carros Livres / Parados (${data.carrosParados.length})`);
  drawTable(
    ['Veículo', 'Placa', 'Status', 'Diária'],
    [90, 30, 30, 32],
    data.carrosParados.map((v) => [
      v.veiculo,
      v.placa,
      v.status,
      formatCurrencyBRL(v.diaria),
    ])
  );

  // 4. Últimos Recebimentos do Período
  drawSectionTitle(`4. Recebimentos no Período (${data.recebimentos.length})`);
  drawTable(
    ['Data', 'Categoria', 'Descrição', 'Valor'],
    [24, 28, 100, 30],
    data.recebimentos.slice(0, 25).map((m) => [
      formatDateBR(m.data_movimentacao),
      m.categoria || 'locacao',
      m.descricao || '-',
      formatCurrencyBRL(m.valor),
    ])
  );

  // 5. Lucro Líquido por Carro (Receita − Manutenção)
  if (Array.isArray(data.lucroPorCarro) && data.lucroPorCarro.length > 0) {
    drawSectionTitle(`5. Lucro Líquido por Carro — Receita x Manutenção (${data.lucroPorCarro.length})`);
    drawTable(
      ['Veículo', 'Placa', 'Receita', 'Manutenção', 'Lucro Líquido'],
      [66, 24, 30, 30, 32],
      data.lucroPorCarro.slice(0, 15).map((c) => [
        c.veiculo,
        c.placa,
        formatCurrencyBRL(c.receita),
        formatCurrencyBRL(c.manutencao),
        formatCurrencyBRL(c.lucro_liquido),
      ])
    );
  }

  // Rodapé
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Oliveira Veículos — Relatório Gerencial (${data.periodoLabel}) — Página ${i} de ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }

  const filename = `Relatorio_Oliveira_${String(data.periodoSlug || 'mes').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  const buffer = Buffer.from(doc.output('arraybuffer'));
  return { buffer, filename };
}
