/**
 * Atualiza o status de um veículo ao finalizar, cancelar ou excluir uma locação,
 * garantindo que NUNCA libere para "disponivel" se ainda existir outra locação ATIVA
 * para o mesmo veiculo_id.
 */
export async function updateVehicleStatusSafely(
  supabase,
  veiculoId,
  excludeLocacaoId = null,
  options = {}
) {
  if (!veiculoId) {
    return { status: null, mantidoLocado: false, outras_locacoes_ativas: [], motivo: 'Sem veiculo_id' };
  }

  let query = supabase
    .from('locacoes')
    .select('id, data_entrega')
    .eq('veiculo_id', veiculoId)
    .eq('status', 'ativa');

  if (excludeLocacaoId !== null && excludeLocacaoId !== undefined) {
    query = query.neq('id', Number(excludeLocacaoId));
  }

  const { data: outrasAtivas, error: checkErr } = await query;
  if (checkErr) throw checkErr;

  const ativasIds = (outrasAtivas || []).map((l) => l.id);

  if (options.enviarManutencao) {
    const { error } = await supabase.from('veiculos').update({ status: 'manutencao' }).eq('id', veiculoId);
    if (error) throw error;
    return {
      status: 'manutencao',
      mantidoLocado: false,
      outras_locacoes_ativas: ativasIds,
      motivo: 'Veículo enviado para manutenção',
    };
  }

  if (ativasIds.length > 0) {
    const { error } = await supabase.from('veiculos').update({ status: 'locado' }).eq('id', veiculoId);
    if (error) throw error;
    const idsStr = ativasIds.map((id) => `#${id}`).join(', ');
    return {
      status: 'locado',
      mantidoLocado: true,
      outras_locacoes_ativas: ativasIds,
      motivo: `Veículo mantido como "locado" porque existe outra locação ativa (${idsStr})`,
    };
  }

  const { error } = await supabase.from('veiculos').update({ status: 'disponivel' }).eq('id', veiculoId);
  if (error) throw error;
  return {
    status: 'disponivel',
    mantidoLocado: false,
    outras_locacoes_ativas: [],
    motivo: 'Veículo liberado para "disponivel" (sem outras locações ativas)',
  };
}
