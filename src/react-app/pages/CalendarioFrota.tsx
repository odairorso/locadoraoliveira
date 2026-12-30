import { useEffect, useMemo, useState } from 'react';
import { Calendar, Car, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { supabase } from '@/react-app/supabase';
import LoadingSpinner from '@/react-app/components/LoadingSpinner';

interface VeiculoCal {
  id: number;
  marca: string;
  modelo: string;
  ano?: number;
  placa: string;
  status: string;
  valor_diaria?: number;
}

interface LocacaoCal {
  id: number;
  veiculo_id: number;
  cliente_id: number;
  data_locacao: string;
  data_entrega: string;
  status: string;
  clientes?: { nome?: string } | null;
}

function addDays(base: Date, offset: number): Date {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + offset);
  return d;
}

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function CalendarioFrotaPage() {
  const [startDate, setStartDate] = useState<Date>(() => new Date());
  const [veiculos, setVeiculos] = useState<VeiculoCal[]>([]);
  const [locacoes, setLocacoes] = useState<LocacaoCal[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState('');

  const dias = useMemo(() => {
    return Array.from({ length: 14 }, (_, i) => {
      const d = addDays(startDate, i);
      return {
        ymd: toYmd(d),
        dia: String(d.getDate()).padStart(2, '0'),
        mes: String(d.getMonth() + 1).padStart(2, '0'),
        semana: d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
      };
    });
  }, [startDate]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [{ data: vData }, { data: lData }, { data: cData }] = await Promise.all([
        supabase
          .from('veiculos')
          .select('id, marca, modelo, ano, placa, status, valor_diaria')
          .order('modelo', { ascending: true }),
        supabase
          .from('locacoes')
          .select('id, veiculo_id, cliente_id, data_locacao, data_entrega, status')
          .eq('status', 'ativa'),
        supabase.from('clientes').select('id, nome'),
      ]);
      const cMap = new Map((cData || []).map((c: any) => [c.id, c.nome]));
      setVeiculos((vData || []) as VeiculoCal[]);
      setLocacoes(
        ((lData || []) as any[]).map((l) => ({
          ...l,
          clientes: { nome: cMap.get(l.cliente_id) || 'Cliente' },
        }))
      );
    } catch (e) {
      console.error('Erro ao carregar calendário da frota:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const hojeYmd = toYmd(new Date());
  const veiculosFiltrados = useMemo(() => {
    const q = filtro.trim().toLowerCase();
    if (!q) return veiculos;
    return veiculos.filter((v) => `${v.marca} ${v.modelo} ${v.placa}`.toLowerCase().includes(q));
  }, [veiculos, filtro]);

  return (
    <div className="space-y-4 dark:text-white">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Calendar className="h-6 w-6 text-amber-400" />
            Calendário da Frota
          </h1>
          <p className="text-sm text-gray-500 dark:text-slate-400">
            Mapa visual de carros livres e locados nos próximos 14 dias
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setStartDate((d) => addDays(d, -7))}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
            title="Semana anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => setStartDate(new Date())}
            className="px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold"
          >
            Hoje
          </button>
          <button
            onClick={() => setStartDate((d) => addDays(d, 7))}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700"
            title="Próxima semana"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={loadData}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
            title="Atualizar"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          placeholder="Filtrar por modelo ou placa..."
          className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-sm w-full sm:w-72"
        />
        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500/60" /> Livre
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-blue-500/40 border border-blue-400" /> Locado
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-rose-500/40 border border-rose-400" /> Manutenção / Vencido
          </span>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/90 shadow-xl">
          <table className="min-w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950/90 border-b border-slate-800">
                <th className="sticky left-0 z-10 bg-slate-950 text-left px-3 py-2.5 font-bold text-slate-300 min-w-[170px] border-r border-slate-800">
                  Veículo / Placa
                </th>
                {dias.map((d) => (
                  <th
                    key={d.ymd}
                    className={`px-1.5 py-2 text-center min-w-[54px] border-r border-slate-800/60 ${
                      d.ymd === hojeYmd ? 'bg-amber-500/20 text-amber-300 font-black' : 'text-slate-400'
                    }`}
                  >
                    <div className="uppercase text-[9px]">{d.semana}</div>
                    <div>{d.dia}/{d.mes}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {veiculosFiltrados.map((v) => {
                const locsVeic = locacoes.filter((l) => l.veiculo_id === v.id);
                return (
                  <tr key={v.id} className="border-b border-slate-800/70 hover:bg-slate-800/30">
                    <td className="sticky left-0 z-10 bg-slate-900 px-3 py-2 border-r border-slate-800">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <Car className="h-3.5 w-3.5 text-amber-400 flex-shrink-0" />
                        <span className="truncate max-w-[130px]">{v.marca} {v.modelo}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{v.placa}</div>
                    </td>
                    {dias.map((d) => {
                      const locDia = locsVeic.find((l) => {
                        const ini = String(l.data_locacao || '').slice(0, 10);
                        const fim = String(l.data_entrega || '').slice(0, 10);
                        return ini && fim && d.ymd >= ini && d.ymd <= fim;
                      });
                      const isManut = v.status === 'manutencao';
                      const isVencida = !locDia && locsVeic.some((l) => String(l.data_entrega || '').slice(0, 10) < hojeYmd && d.ymd === hojeYmd);

                      let cellCls = 'bg-emerald-500/10 text-emerald-400';
                      let label = 'Livre';
                      let title = `${v.placa} — Livre em ${d.dia}/${d.mes}`;

                      if (isManut) {
                        cellCls = 'bg-rose-500/25 text-rose-300 font-bold';
                        label = 'Manut.';
                        title = `${v.placa} em manutenção`;
                      } else if (locDia) {
                        const first = String(locDia.clientes?.nome || 'Locado').split(' ')[0];
                        cellCls = 'bg-blue-500/30 text-blue-200 font-bold';
                        label = first.slice(0, 7);
                        title = `#${locDia.id} — ${locDia.clientes?.nome || 'Cliente'} (${locDia.data_locacao} a ${locDia.data_entrega})`;
                      } else if (isVencida) {
                        cellCls = 'bg-rose-500/30 text-rose-200 font-bold';
                        label = 'Atraso';
                        title = 'Contrato vencido sem devolução';
                      }

                      return (
                        <td
                          key={d.ymd}
                          title={title}
                          className={`px-1 py-2 text-center border-r border-slate-800/50 ${cellCls}`}
                        >
                          <span className="text-[10px]">{label}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
