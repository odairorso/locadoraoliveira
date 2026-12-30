import { useState, useEffect, useMemo } from 'react';
import { Search, Plus, Edit, Trash2, FileText, Calendar, DollarSign, User, Car, CheckCircle, XCircle, Clock, QrCode, Download, Share2, Printer, X, RefreshCw, AlertTriangle } from 'lucide-react';
import { downloadContractPdf, shareContractPdfToWhatsApp } from '@/react-app/lib/contractPdf';
import { useApi, useMutation } from '@/react-app/hooks/useApi';
import LoadingSpinner from '@/react-app/components/LoadingSpinner';
import PixModal from '@/react-app/components/PixModal';
import ClientSelectModal from '@/react-app/components/ClientSelectModal';
import VehicleSelectModal from '@/react-app/components/VehicleSelectModal';
import { supabase } from '@/react-app/supabase';
import { useNetworkReconnect } from '@/react-app/hooks/useNetworkReconnect';
import { getTodayLocalString } from '@/react-app/utils/formatters';
import type { Locacao, LocacaoCreate, Cliente, Veiculo } from '@/shared/types';

export default function LocacoesPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingLocacao, setEditingLocacao] = useState<Locacao | null>(null);
  const [showPixModal, setShowPixModal] = useState(false);
  const [pixLocacao, setPixLocacao] = useState<any>(null);
  const [configEmpresa, setConfigEmpresa] = useState<any>(null);

  const [formData, setFormData] = useState<LocacaoCreate>({
    cliente_id: 0,
    veiculo_id: 0,
    data_locacao: new Date().toISOString().split('T')[0],
    data_entrega: '',
    valor_diaria: 0,
    valor_total: 0,
    valor_caucao: 0,
    valor_seguro: 0,
    status: 'ativa',
    observacoes: '',
  });

  const { data: locacoes, loading, error, refetch } = useApi<(Locacao & { cliente_nome: string; veiculo_info: string })[]>(
    '/api/locacoes'
  );

  const filteredLocacoes = useMemo(() => {
    if (!locacoes) return [];

    const hoje = getTodayLocalString();

    return locacoes.filter(locacao => {
      // 1. Filtrar por Vencidas (Locações ativas onde data_entrega já expirou)
      if (statusFilter === 'vencida' || statusFilter === 'vencidas') {
        if (locacao.status !== 'ativa' || !locacao.data_entrega || locacao.data_entrega >= hoje) {
          return false;
        }
      } else if (statusFilter && locacao.status !== statusFilter) {
        return false;
      }

      // 2. Filtrar por termo de busca
      if (search) {
        const searchLower = search.toLowerCase();
        const idMatch = String(locacao.id).includes(searchLower);
        const clienteMatch = locacao.cliente_nome ? locacao.cliente_nome.toLowerCase().includes(searchLower) : false;
        const veiculoMatch = locacao.veiculo_info ? locacao.veiculo_info.toLowerCase().includes(searchLower) : false;
        const obsMatch = locacao.observacoes ? locacao.observacoes.toLowerCase().includes(searchLower) : false;

        return idMatch || clienteMatch || veiculoMatch || obsMatch;
      }

      return true;
    });
  }, [locacoes, search, statusFilter]);

  const { data: clientes, loading: loadingClientes } = useApi<Cliente[]>('/api/clientes');
  const { data: veiculosDisponiveis, loading: loadingVeiculos } = useApi<Veiculo[]>(
    editingLocacao ? '/api/veiculos' : '/api/veiculos?status=disponivel'
  );
  const { mutate: createLocacao, loading: creating } = useMutation<Locacao, LocacaoCreate>();
  const { mutate: updateLocacao, loading: updating } = useMutation<Locacao, Partial<LocacaoCreate>>();
  const { mutate: deleteLocacao, loading: deleting } = useMutation();

  const isLoading = creating || updating || deleting;

  useEffect(() => {
    supabase.from('configuracoes_empresa').select('*').limit(1).single().then(({ data }) => {
      if (data) setConfigEmpresa(data);
    });

    const params = new URLSearchParams(location.search);
    const status = params.get('status');
    if (status) {
      setStatusFilter(status);
    }
    const action = params.get('action');
    if (action === 'new') {
      setShowForm(true);
    }
  }, [location.search]);

  // Reconecta automaticamente quando trocar de rede (Wi-Fi -> 4G)
  useNetworkReconnect(() => {
    supabase.from('configuracoes_empresa').select('*').limit(1).single().then(({ data }) => {
      if (data) setConfigEmpresa(data);
    });
    // As listas via useApi já refazem por conta própria ao voltar a conexão
  });

  const calculateTotal = () => {
    if (formData.data_locacao && formData.data_entrega && formData.valor_diaria) {
      const startDate = new Date(formData.data_locacao);
      const endDate = new Date(formData.data_entrega);
      const days = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
      const total = days > 0 ? days * formData.valor_diaria : 0;
      setFormData(prev => ({ ...prev, valor_total: total }));
    }
  };

  useEffect(() => {
    // Só calcula automaticamente quando não está editando uma locação existente
    if (!editingLocacao) {
      calculateTotal();
    }
  }, [formData.data_locacao, formData.data_entrega, formData.valor_diaria, editingLocacao]);

  const handleVeiculoChange = (veiculoId: number) => {
    const veiculo = veiculosDisponiveis?.find(v => v.id === veiculoId);
    if (veiculo) {
      setFormData(prev => ({
        ...prev,
        veiculo_id: veiculoId,
        valor_diaria: veiculo.valor_diaria || prev.valor_diaria
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (formData.valor_total <= 0) {
      alert('Valor total deve ser maior que zero');
      return;
    }

    let result;
    if (editingLocacao) {
      result = await updateLocacao(`/api/locacoes/${editingLocacao.id}`, formData, 'PUT');
    } else {
      result = await createLocacao('/api/locacoes', formData);
    }

    if (result) {
      resetForm();
      refetch();
    }
  };

  const handleEdit = (locacao: Locacao) => {
    setEditingLocacao(locacao);
    setFormData({
      cliente_id: locacao.cliente_id,
      veiculo_id: locacao.veiculo_id,
      data_locacao: locacao.data_locacao,
      data_entrega: locacao.data_entrega,
      valor_diaria: locacao.valor_diaria,
      valor_total: locacao.valor_total,
      valor_caucao: locacao.valor_caucao || 0,
      valor_seguro: locacao.valor_seguro || 0,
      status: locacao.status,
      observacoes: locacao.observacoes || '',
    });
    setShowForm(true);
  };

  const handleDelete = async (locacao: Locacao) => {
    if (confirm(`Tem certeza que deseja excluir esta locação?`)) {
      const result = await deleteLocacao(`/api/locacoes/${locacao.id}`, {}, 'DELETE');
      if (result) refetch();
    }
  };

  const handleFinishLocacao = async (locacao: Locacao) => {
    if (confirm('Tem certeza que deseja finalizar esta locação?')) {
      const result = await updateLocacao(`/api/locacoes/${locacao.id}`, { status: 'finalizada' }, 'PUT');
      if (result) {
        refetch();
      } else {
        alert('Erro: A finalização falhou. Tente novamente.');
      }
    }
  };

  const resetForm = () => {
    setShowForm(false);
    setEditingLocacao(null);
    setFormData({
      cliente_id: 0,
      veiculo_id: 0,
      data_locacao: new Date().toISOString().split('T')[0],
      data_entrega: '',
      valor_diaria: 0,
      valor_total: 0,
      valor_caucao: 0,
      valor_seguro: 0,
      status: 'ativa',
      observacoes: '',
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'ativa':
        return 'bg-green-100 dark:bg-green-800 text-green-800 dark:text-green-200';
      case 'finalizada':
        return 'bg-blue-100 dark:bg-blue-800 text-blue-800 dark:text-blue-200';
      case 'cancelada':
        return 'bg-red-100 dark:bg-red-800 text-red-800 dark:text-red-200';
      default:
        return 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'ativa':
        return 'Ativa';
      case 'finalizada':
        return 'Finalizada';
      case 'cancelada':
        return 'Cancelada';
      default:
        return status;
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'ativa':
        return <Clock className="h-4 w-4" />;
      case 'finalizada':
        return <CheckCircle className="h-4 w-4" />;
      case 'cancelada':
        return <XCircle className="h-4 w-4" />;
      default:
        return <Clock className="h-4 w-4" />;
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(value);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString + 'T00:00:00').toLocaleDateString('pt-BR');
  };

  const formatDateForInput = (dateString: string) => {
    if (!dateString) return '';
    // Se contiver uma barra, é uma data dd/mm/yyyy parcial ou completa.
    if (dateString.includes('/')) {
      return dateString;
    }
    // Se contiver um hífen, provavelmente é uma data yyyy-mm-dd do estado.
    if (dateString.includes('-')) {
      const parts = dateString.split('-');
      // Verifica se é uma estrutura yyyy-mm-dd válida antes de dividir.
      if (parts.length === 3 && parts[0].length === 4) {
        const [year, month, day] = parts;
        return `${day}/${month}/${year}`;
      }
    }
    // Caso contrário, é uma entrada parcial (por exemplo, "1", "12") que ainda não foi formatada.
    // Retorna como está para evitar o erro "undefined/undefined/...".
    return dateString;
  };

  const formatDateFromInput = (dateString: string) => {
    if (!dateString) return '';
    // Convert from dd/mm/yyyy to yyyy-mm-dd for input value
    const [day, month, year] = dateString.split('/');
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  };

  const [showContractPreview, setShowContractPreview] = useState(false);
  const [contractData, setContractData] = useState<any>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);
  const [renewLocacao, setRenewLocacao] = useState<any>(null);
  const [renewDias, setRenewDias] = useState<number>(3);
  const [isRenewing, setIsRenewing] = useState(false);
  const [showMultaModal, setShowMultaModal] = useState(false);
  const [multaPlaca, setMultaPlaca] = useState('');
  const [multaData, setMultaData] = useState('');
  const [multaResultado, setMultaResultado] = useState<any>(null);
  const [buscandoMulta, setBuscandoMulta] = useState(false);

  const buildContractData = async (locacao: any) => {
    let cliente = locacao.clientes;
    let veiculo = locacao.veiculos;

    if (!cliente && locacao.cliente_id) {
      const { data } = await supabase.from('clientes').select('*').eq('id', locacao.cliente_id).maybeSingle();
      if (data) cliente = data;
    }

    if (!veiculo && locacao.veiculo_id) {
      const { data } = await supabase.from('veiculos').select('*').eq('id', locacao.veiculo_id).maybeSingle();
      if (data) veiculo = data;
    }

    const docCliente = cliente?.cpf_cnpj || cliente?.documento || cliente?.cpf || '';
    const tipoDoc = cliente?.tipo_documento || (docCliente.replace(/\D/g, '').length > 11 ? 'CNPJ' : 'CPF');
    const endCompleto = [
      cliente?.endereco,
      cliente?.bairro,
      `${cliente?.cidade || 'Naviraí'} - ${cliente?.estado || 'MS'}`,
      cliente?.cep ? `CEP ${cliente?.cep}` : ''
    ].filter(Boolean).join(', ') || 'Naviraí - MS';

    return {
      cliente_nome: cliente?.nome || locacao.cliente_nome || 'Cliente',
      cliente_cpf_cnpj: docCliente || 'Não informado',
      cliente_tipo_doc: tipoDoc,
      cliente_telefone: cliente?.telefone || cliente?.celular || cliente?.whatsapp || '',
      endereco_completo: endCompleto,
      veiculo_marca: veiculo?.marca || '',
      veiculo_modelo: veiculo?.modelo || 'Veículo',
      veiculo_ano: veiculo?.ano || '',
      veiculo_placa: veiculo?.placa || '',
      valor_veiculo_formatted: formatCurrency(Number(veiculo?.valor_mercado || veiculo?.valor_tabela || 0)),
      valor_diaria_formatted: formatCurrency(Number(locacao.valor_diaria || 0)),
      valor_total_formatted: formatCurrency(Number(locacao.valor_total || 0)),
      valor_caucao_formatted: formatCurrency(Number(locacao.valor_caucao || 0)),
      valor_caucao_extenso: Number(locacao.valor_caucao || 0) > 0 ? `(caução de ${formatCurrency(Number(locacao.valor_caucao))})` : '',
      data_locacao_formatted: formatDate(locacao.data_locacao),
      data_entrega_formatted: formatDate(locacao.data_entrega),
      data_atual_formatted: new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }),
      observacoes: locacao.observacoes || ''
    };
  };

  const viewContract = async (locacao: Locacao) => {
    try {
      setPdfFeedback(null);
      const data = await buildContractData(locacao);
      setContractData(data);
      setShowContractPreview(true);
    } catch (error) {
      console.error('Erro ao montar contrato:', error);
      alert('Erro ao carregar contrato');
    }
  };

  const downloadContract = async (locacao: Locacao) => {
    try {
      setIsGeneratingPdf(true);
      setPdfFeedback(null);
      const data = await buildContractData(locacao);
      setContractData(data);
      const filename = await downloadContractPdf(data);
      setPdfFeedback(`PDF salvo: ${filename}`);
    } catch (error) {
      console.error('Erro ao gerar PDF do contrato:', error);
      alert('Erro ao gerar PDF do contrato');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadCurrentPdf = async () => {
    if (!contractData) return;
    try {
      setIsGeneratingPdf(true);
      const filename = await downloadContractPdf(contractData);
      setPdfFeedback(`PDF salvo: ${filename}`);
    } catch (error) {
      console.error('Erro ao baixar PDF:', error);
      alert('Erro ao baixar PDF do contrato');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleShareContractWhatsApp = async (locacao?: Locacao) => {
    try {
      setIsGeneratingPdf(true);
      setPdfFeedback(null);
      const data = locacao ? await buildContractData(locacao) : contractData;
      if (!data) return;
      if (locacao) setContractData(data);
      const result = await shareContractPdfToWhatsApp(data);
      if (result === 'shared') {
        setPdfFeedback('Contrato PDF compartilhado!');
      } else if (result === 'downloaded_and_whatsapp') {
        setPdfFeedback('PDF baixado e WhatsApp aberto! Anexe o arquivo na conversa.');
      }
    } catch (error) {
      console.error('Erro ao compartilhar contrato no WhatsApp:', error);
      alert('Erro ao compartilhar contrato em PDF');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const printContract = () => {
    const printContent = document.getElementById('contract-content');
    if (!printContent) return;
    // Em celulares/WebViews, evita window.open que trava a tela — baixa o PDF real.
    if (window.innerWidth < 768) {
      handleDownloadCurrentPdf();
      return;
    }
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const frameDoc = iframe.contentWindow?.document;
    if (!frameDoc) {
      document.body.removeChild(iframe);
      handleDownloadCurrentPdf();
      return;
    }
    frameDoc.open();
    frameDoc.write(`
      <html>
        <head>
          <title>Contrato de Locação</title>
          <style>
            @media print {
              @page { size: a4; margin: 1.5cm 1cm; }
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; margin: 0 !important; padding: 0 !important; }
              * { background: white !important; color: black !important; }
              .contract-page { margin: 0 !important; padding: 10px !important; box-sizing: border-box; }
              .camera-term-page { page-break-before: always; border-top: none !important; margin-top: 0 !important; padding-top: 0 !important; }
            }
            body { font-family: Arial, sans-serif; line-height: 1.3; margin: 10px; background: white !important; color: black !important; }
            h1 { margin: 15px 0; font-size: 1.2em; }
            h3 { margin: 15px 0 8px 0; font-size: 1.0em; }
            p { margin: 5px 0; }
            .signature-section { margin-top: 25px; page-break-inside: avoid; }
          </style>
        </head>
        <body>${printContent.innerHTML}</body>
      </html>
    `);
    frameDoc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (iframe.parentNode) document.body.removeChild(iframe);
      }, 1500);
    }, 200);
  };

  const handleConfirmRenew = async () => {
    if (!renewLocacao || renewDias <= 0) return;
    setIsRenewing(true);
    try {
      const entregaBase = String(renewLocacao.data_entrega || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const dt = new Date(`${entregaBase}T12:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() + Math.round(renewDias));
      const novaEntrega = dt.toISOString().slice(0, 10);
      const diaria = Number(renewLocacao.valor_diaria || 0);
      const adicional = Math.round(renewDias * diaria * 100) / 100;
      const novoTotal = Math.round((Number(renewLocacao.valor_total || 0) + adicional) * 100) / 100;
      const obsNova = [
        renewLocacao.observacoes || '',
        `Renovada +${renewDias}d até ${formatDate(novaEntrega)} (+${formatCurrency(adicional)})`,
      ].filter(Boolean).join(' | ');

      const { error } = await supabase
        .from('locacoes')
        .update({ data_entrega: novaEntrega, valor_total: novoTotal, observacoes: obsNova })
        .eq('id', renewLocacao.id);
      if (error) throw error;

      alert(`Locação #${renewLocacao.id} renovada até ${formatDate(novaEntrega)} (+${formatCurrency(adicional)})!`);
      setRenewLocacao(null);
      refetch();
    } catch (err) {
      console.error('Erro ao renovar locação:', err);
      alert('Erro ao renovar locação.');
    } finally {
      setIsRenewing(false);
    }
  };

  const handleBuscarMulta = async () => {
    const pClean = multaPlaca.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (!pClean || !multaData) {
      alert('Informe a placa e a data da infração.');
      return;
    }
    setBuscandoMulta(true);
    setMultaResultado(null);
    try {
      const { data: todosV } = await supabase.from('veiculos').select('id, marca, modelo, placa').limit(200);
      const veic = (todosV || []).find((v: any) => String(v.placa || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase() === pClean);
      if (!veic) {
        setMultaResultado({ encontrado: false, erro: `Placa ${pClean} não encontrada.` });
        return;
      }
      const { data: locs } = await supabase
        .from('locacoes')
        .select('id, cliente_id, data_locacao, data_entrega, valor_total')
        .eq('veiculo_id', veic.id)
        .lte('data_locacao', multaData)
        .gte('data_entrega', multaData)
        .order('id', { ascending: false });
      if (!locs || locs.length === 0) {
        setMultaResultado({ encontrado: false, erro: `Nenhuma locação encontrada para ${veic.placa} em ${formatDate(multaData)}.` });
        return;
      }
      const loc = locs[0];
      const { data: cli } = await supabase.from('clientes').select('id, nome, documento, celular').eq('id', loc.cliente_id).maybeSingle();
      setMultaResultado({ encontrado: true, veiculo: veic, locacao: loc, cliente: cli });
    } catch (err) {
      console.error('Erro ao rastrear multa:', err);
      setMultaResultado({ encontrado: false, erro: 'Erro ao consultar multa.' });
    } finally {
      setBuscandoMulta(false);
    }
  };

  return (
    <div className="space-y-6 dark:text-white">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Locações</h1>
          <p className="text-gray-600 dark:text-gray-400 mt-1">Gerencie contratos de locação de veículos</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setMultaResultado(null);
              setShowMultaModal(true);
            }}
            className="inline-flex items-center px-3 py-2 border border-amber-500/40 rounded-md text-xs sm:text-sm font-bold text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 transition-colors"
          >
            <AlertTriangle className="h-4 w-4 mr-1.5" />
            Rastrear Multa
          </button>
          <button
            onClick={() => setShowForm(true)}
            disabled={!loadingClientes && !loadingVeiculos && (!clientes?.length || !veiculosDisponiveis?.length)}
            className="inline-flex items-center px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="h-4 w-4 mr-2" />
            Nova Locação
          </button>
        </div>
      </div>

      {/* Alert if no clients or vehicles (only show after loading finishes) */}
      {!loadingClientes && !loadingVeiculos && (!clientes?.length || !veiculosDisponiveis?.length) && (
        <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-700 rounded-md p-4">
          <p className="text-yellow-800 dark:text-yellow-200">
            {!clientes?.length && !veiculosDisponiveis?.length
              ? 'É necessário cadastrar clientes e veículos antes de criar locações.'
              : !clientes?.length
                ? 'É necessário cadastrar clientes antes de criar locações.'
                : 'É necessário ter veículos disponíveis para criar locações.'
            }
          </p>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            placeholder="Pesquisar por cliente ou veículo..."
            className="pl-10 pr-4 py-3 sm:py-2 w-full border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-base sm:text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-base sm:text-sm min-w-[140px]"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">Todos os Status</option>
          <option value="vencida">⚠️ Locações Vencidas</option>
          <option value="ativa">Ativas</option>
          <option value="finalizada">Finalizadas</option>
          <option value="cancelada">Canceladas</option>
        </select>
      </div>

      {/* Rental Form Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in">
          <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 shadow-2xl rounded-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
            <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-4 sm:p-5 text-white flex justify-between items-center flex-shrink-0">
              <h3 className="text-base font-bold">
                {editingLocacao ? 'Editar Locação' : 'Nova Locação'}
              </h3>
              <button onClick={resetForm} className="p-1 rounded-full bg-black/20 hover:bg-black/40 text-white">✕</button>
            </div>

            <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <ClientSelectModal
                      selectedClientId={formData.cliente_id}
                      onSelectClient={(cliente) => setFormData({ ...formData, cliente_id: cliente.id || 0 })}
                      clientes={clientes || []}
                      loading={loadingClientes}
                      label="Cliente *"
                      required
                    />
                  </div>

                  <div>
                    <VehicleSelectModal
                      selectedVehicleId={formData.veiculo_id}
                      onSelectVehicle={(veiculo) => handleVeiculoChange(veiculo.id || 0)}
                      veiculos={veiculosDisponiveis || []}
                      loading={loadingVeiculos}
                      label="Veículo *"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Data de Locação *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="dd/mm/yyyy"
                      maxLength={10}
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={formData.data_locacao ? formatDateForInput(formData.data_locacao) : ''}
                      onChange={(e) => {
                        const rawValue = e.target.value.replace(/\D/g, '');
                        const formattedValue = rawValue.replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2}\/\d{2})(\d)/, '$1/$2');

                        if (rawValue.length === 8) {
                          const formattedDate = formatDateFromInput(formattedValue);
                          setFormData({ ...formData, data_locacao: formattedDate });
                        } else {
                          setFormData({ ...formData, data_locacao: formattedValue });
                        }
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Data de Entrega *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="dd/mm/yyyy"
                      maxLength={10}
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={formData.data_entrega ? formatDateForInput(formData.data_entrega) : ''}
                      onChange={(e) => {
                        const rawValue = e.target.value.replace(/\D/g, '');
                        const formattedValue = rawValue.replace(/(\d{2})(\d)/, '$1/$2').replace(/(\d{2}\/\d{2})(\d)/, '$1/$2');

                        if (rawValue.length === 8) {
                          const formattedDate = formatDateFromInput(formattedValue);
                          setFormData({ ...formData, data_entrega: formattedDate });
                        } else {
                          setFormData({ ...formData, data_entrega: formattedValue });
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Valor da Diária (R$) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={formData.valor_diaria}
                      onChange={(e) => setFormData({ ...formData, valor_diaria: parseFloat(e.target.value) || 0 })}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Dias
                    </label>
                    <input
                      type="text"
                      disabled
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md bg-gray-50 dark:bg-gray-600 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={(() => {
                        if (formData.data_locacao && formData.data_entrega) {
                          const startDate = new Date(formData.data_locacao);
                          const endDate = new Date(formData.data_entrega);
                          if (!isNaN(startDate.getTime()) && !isNaN(endDate.getTime())) {
                            const diff = Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
                            return diff >= 0 ? diff : 0;
                          }
                        }
                        return 0;
                      })()}
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Valor Total (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 font-bold text-green-600 dark:text-green-400 text-base sm:text-sm"
                      value={formData.valor_total}
                      onChange={(e) => setFormData({ ...formData, valor_total: parseFloat(e.target.value) || 0 })}
                      placeholder="Valor total da locação"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Valor da Caução (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={formData.valor_caucao || ''}
                      onChange={(e) => setFormData({ ...formData, valor_caucao: parseFloat(e.target.value) || 0 })}
                      placeholder="Ex: 500.00"
                    />
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Deixe 0 se isento</p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Valor do Seguro (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={formData.valor_seguro || ''}
                      onChange={(e) => setFormData({ ...formData, valor_seguro: parseFloat(e.target.value) || 0 })}
                      placeholder="Ex: 100.00"
                    />
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Deixe 0 se isento</p>
                  </div>
                </div>

                {editingLocacao && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                      Status
                    </label>
                    <select
                      className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                    >
                      <option value="ativa">Ativa</option>
                      <option value="finalizada">Finalizada</option>
                      <option value="cancelada">Cancelada</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    Observações
                  </label>
                  <textarea
                    rows={3}
                    className="w-full px-3 py-3 sm:py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-base sm:text-sm"
                    value={formData.observacoes || ''}
                    onChange={(e) => setFormData({ ...formData, observacoes: e.target.value })}
                    placeholder="Observações adicionais sobre a locação..."
                  />
                </div>

                <div className="flex flex-col sm:flex-row justify-end space-y-3 sm:space-y-0 sm:space-x-3 pt-4">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="w-full sm:w-auto px-4 py-3 sm:py-2 text-base sm:text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-200 dark:bg-gray-600 rounded-md hover:bg-gray-300 dark:hover:bg-gray-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-500 min-h-[44px]"
                    disabled={isLoading}
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="w-full sm:w-auto px-4 py-3 sm:py-2 text-base sm:text-sm font-medium text-white bg-gradient-to-r from-blue-500 to-blue-600 rounded-md hover:from-blue-600 hover:to-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 min-h-[44px]"
                    disabled={isLoading || formData.valor_total <= 0}
                  >
                    {isLoading ? 'Salvando...' : editingLocacao ? 'Atualizar' : 'Criar Locação'}
                  </button>
                </div>
              </form>
          </div>
        </div>
      )}

      {/* Rentals List */}
      <div className="bg-white dark:bg-gray-800 shadow rounded-lg">
        {loading ? (
          <LoadingSpinner text="Carregando locações..." />
        ) : error ? (
          <div className="p-4 bg-red-50 dark:bg-red-900 border border-red-200 dark:border-red-700 rounded-md">
            <p className="text-red-800 dark:text-red-200">Erro ao carregar locações: {error}</p>
          </div>
        ) : !filteredLocacoes || filteredLocacoes.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="h-12 w-12 mx-auto mb-4 text-gray-400" />
            <p className="text-gray-500 dark:text-gray-400">Nenhuma locação encontrada</p>
            {(search || statusFilter) && <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">Tente filtros diferentes</p>}
          </div>
        ) : (
          <div className="divide-y divide-gray-200 dark:divide-gray-700">
            {filteredLocacoes.map((locacao) => (
              <div key={locacao.id} className="p-3 sm:p-6 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start space-y-3 sm:space-y-0">
                  <div className="flex-1">
                    <div className="flex flex-col sm:flex-row sm:items-center space-y-2 sm:space-y-0 sm:space-x-3 mb-3">
                      <h3 className="text-base sm:text-lg font-semibold text-gray-900 dark:text-white">
                        Locação #{locacao.id}
                      </h3>
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium self-start ${getStatusColor(locacao.status)}`}>
                        {getStatusIcon(locacao.status)}
                        <span className="ml-1">{getStatusText(locacao.status)}</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4 text-sm text-gray-600 dark:text-gray-400">
                      <div className="flex items-center space-x-2">
                        <User className="h-4 w-4 text-blue-500 flex-shrink-0" />
                        <span className="truncate">{locacao.cliente_nome}</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Car className="h-4 w-4 text-green-500 flex-shrink-0" />
                        <span className="truncate">{locacao.veiculo_info}</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <Calendar className="h-4 w-4 text-purple-500 flex-shrink-0" />
                        <span className="text-xs sm:text-sm">{formatDate(locacao.data_locacao)} a {formatDate(locacao.data_entrega)}</span>
                      </div>
                      <div className="flex items-center space-x-2">
                        <DollarSign className="h-4 w-4 text-yellow-500 flex-shrink-0" />
                        <span className="font-semibold">{formatCurrency(locacao.valor_total)}</span>
                      </div>
                    </div>

                    {locacao.observacoes && (
                      <div className="mt-3 text-sm text-gray-600 dark:text-gray-400">
                        <strong>Observações:</strong> <span className="break-words">{locacao.observacoes}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-row sm:flex-col space-x-2 sm:space-x-0 sm:space-y-2 sm:ml-4 overflow-x-auto sm:overflow-x-visible">
                    <button
                      onClick={() => viewContract(locacao)}
                      className="inline-flex items-center px-2 sm:px-3 py-2 sm:py-1.5 border border-blue-300 dark:border-blue-600 text-xs font-medium rounded text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-800 hover:bg-blue-100 dark:hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 min-h-[44px] sm:min-h-0 whitespace-nowrap"
                    >
                      <FileText className="h-3 w-3 mr-1 flex-shrink-0" />
                      <span className="hidden sm:inline">Ver Contrato</span>
                      <span className="sm:hidden">Ver</span>
                    </button>

                    <button
                      onClick={() => handleShareContractWhatsApp(locacao)}
                      disabled={isGeneratingPdf}
                      className="inline-flex items-center px-2 sm:px-3 py-2 sm:py-1.5 border border-green-500/40 text-xs font-bold rounded text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-900/40 hover:bg-green-100 dark:hover:bg-green-800/60 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500 min-h-[44px] sm:min-h-0 whitespace-nowrap disabled:opacity-50"
                      title="Enviar Contrato em PDF no WhatsApp"
                    >
                      <Share2 className="h-3.5 w-3.5 mr-1 flex-shrink-0" />
                      <span className="hidden sm:inline">WhatsApp PDF</span>
                      <span className="sm:hidden">WhatsApp</span>
                    </button>

                    <button
                      onClick={() => downloadContract(locacao)}
                      disabled={isGeneratingPdf}
                      className="inline-flex items-center px-2 sm:px-3 py-2 sm:py-1.5 border border-gray-300 dark:border-gray-600 text-xs font-medium rounded text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 min-h-[44px] sm:min-h-0 whitespace-nowrap disabled:opacity-50"
                      title="Baixar Contrato em PDF"
                    >
                      <Download className="h-3 w-3 mr-1 flex-shrink-0" />
                      <span className="hidden sm:inline">Baixar PDF</span>
                      <span className="sm:hidden">PDF</span>
                    </button>

                    <button
                      onClick={() => {
                        setPixLocacao(locacao);
                        setShowPixModal(true);
                      }}
                      className="inline-flex items-center px-2 sm:px-3 py-2 sm:py-1.5 border border-emerald-500/40 text-xs font-bold rounded-lg text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition-colors min-h-[44px] sm:min-h-0 whitespace-nowrap"
                      title="Gerar PIX"
                    >
                      <QrCode className="h-3.5 w-3.5 mr-1 text-emerald-400 flex-shrink-0" />
                      <span>PIX</span>
                    </button>

                    {locacao.status === 'ativa' && (
                      <>
                        <button
                          onClick={() => {
                            setRenewLocacao(locacao);
                            setRenewDias(3);
                          }}
                          className="inline-flex items-center px-2 sm:px-3 py-2 sm:py-1.5 border border-amber-500/40 text-xs font-bold rounded text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 min-h-[44px] sm:min-h-0 whitespace-nowrap"
                          title="Renovar contrato"
                        >
                          <RefreshCw className="h-3 w-3 mr-1 flex-shrink-0" />
                          <span>Renovar</span>
                        </button>
                        <button
                          onClick={() => handleFinishLocacao(locacao)}
                          className="inline-flex items-center px-2 sm:px-3 py-2 sm:py-1.5 border border-green-300 dark:border-green-600 text-xs font-medium rounded text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-800 hover:bg-green-100 dark:hover:bg-green-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500 min-h-[44px] sm:min-h-0 whitespace-nowrap"
                        >
                          <CheckCircle className="h-3 w-3 mr-1 flex-shrink-0" />
                          <span className="hidden sm:inline">Finalizar</span>
                          <span className="sm:hidden">Fim</span>
                        </button>
                      </>
                    )}

                    <div className="flex space-x-1">
                      <button
                        onClick={() => handleEdit(locacao)}
                        className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900 rounded transition-colors"
                        disabled={isLoading}
                      >
                        <Edit className="h-3 w-3" />
                      </button>
                      <button
                        onClick={() => handleDelete(locacao)}
                        className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900 rounded transition-colors"
                        disabled={isLoading}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Contract Preview Modal */}
      {showContractPreview && contractData && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in">
          <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-800 shadow-2xl rounded-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
            <div className="bg-gradient-to-r from-blue-600 to-indigo-700 p-3 sm:p-4 text-white flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 flex-shrink-0">
              <div className="flex items-center justify-between">
                <h3 className="text-sm sm:text-base font-bold">Contrato de Locação</h3>
                <button
                  onClick={() => setShowContractPreview(false)}
                  className="sm:hidden p-1.5 bg-black/25 hover:bg-black/40 text-white rounded-lg"
                  aria-label="Fechar contrato"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleShareContractWhatsApp()}
                  disabled={isGeneratingPdf}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold text-xs shadow disabled:opacity-50"
                >
                  <Share2 className="h-4 w-4" />
                  {isGeneratingPdf ? 'Gerando...' : 'Enviar WhatsApp (PDF)'}
                </button>
                <button
                  onClick={handleDownloadCurrentPdf}
                  disabled={isGeneratingPdf}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-bold text-xs shadow disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Baixar PDF
                </button>
                <button
                  onClick={printContract}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/15 hover:bg-white/25 text-white rounded-lg font-bold text-xs"
                >
                  <Printer className="h-4 w-4" />
                  Imprimir
                </button>
                <button
                  onClick={() => setShowContractPreview(false)}
                  className="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 bg-black/20 hover:bg-black/40 text-white rounded-lg font-bold text-xs"
                >
                  <X className="h-4 w-4" />
                  Fechar
                </button>
              </div>
            </div>
            {pdfFeedback && (
              <div className="bg-emerald-950/90 border-b border-emerald-500/30 px-4 py-2 text-xs text-emerald-200 font-medium flex items-center justify-between flex-shrink-0">
                <span>{pdfFeedback}</span>
                <button onClick={() => setPdfFeedback(null)} className="text-emerald-300 hover:text-white ml-2">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="p-2 sm:p-4 overflow-y-auto flex-1 bg-slate-950">
              <div id="contract-content" className="contract-preview bg-white text-black p-3 sm:p-6 md:p-8 rounded-xl shadow" style={{ fontFamily: 'Arial, sans-serif', lineHeight: '1.4', fontSize: window.innerWidth < 640 ? '11px' : '12px' }}>
              <div className="contract-page">
                <div className="text-center mb-4 sm:mb-8">
                  <h1 className="text-2xl font-bold">Oliveira Veiculos</h1>
                  <p>Av. Campo Grande, 707 - Centro, Navirai - MS, 79947-033</p>
                  <h1 className="text-lg sm:text-xl md:text-2xl font-bold mb-2 sm:mb-4 mt-4">CONTRATO DE LOCAÇÃO DE VEÍCULO</h1>
                </div>

                <div style={{ color: '#000', fontSize: window.innerWidth < 640 ? '10px' : '12px', lineHeight: '1.4' }}>
                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0', textAlign: 'justify' }}>
                    <strong>Entre:</strong> a pessoa jurídica L DOS SANTOS DE OLIVEIRA LTDA, inscrita sob o CNPJ n.º 17.909.442/0001-58,
                    com sede em Av campo grande 707 centro, neste ato representada, conforme poderes especialmente
                    conferidos, por: João Roberto dos Santos de Oliveira, na qualidade de: Administrador,
                    CPF n.º 008.714.291-01, carteira de identidade n.º 1447272 doravante denominada <strong>LOCADORA</strong>, e:
                  </p>

                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0', textAlign: 'justify' }}>
                    <strong>{contractData?.cliente_nome || '[Nome do Cliente]'}</strong>, {contractData?.cliente_tipo_doc || 'CPF'} n.º <strong>{contractData?.cliente_cpf_cnpj || '[CPF/CNPJ]'}</strong>,
                    residente em: <strong>{contractData?.endereco_completo || '[Endereço]'}</strong>,
                    doravante denominado <strong>LOCATÁRIO</strong>.
                  </p>

                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0' }}>As partes acima identificadas têm entre si justo e acertado o presente contrato de locação de veículo, ficando desde já aceito nas cláusulas e condições abaixo descritas.</p>

                  <h3 style={{ margin: window.innerWidth < 640 ? '15px 0 8px 0' : '20px 0 10px 0', fontWeight: 'bold', fontSize: window.innerWidth < 640 ? '11px' : '12px' }}>CLÁUSULA 1ª – DO OBJETO</h3>
                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0', textAlign: 'justify' }}>Por meio deste contrato, que firmam entre si a LOCADORA e o LOCATÁRIO, regula-se a locação do veículo:</p>
                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0', textAlign: 'justify' }}><strong>{contractData?.veiculo_marca || '[Marca]'} {contractData?.veiculo_modelo || '[Modelo]'} ano {contractData?.veiculo_ano || '[Ano]'}</strong></p>
                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0', textAlign: 'justify' }}>Com placa <strong>{contractData?.veiculo_placa || '[Placa]'}</strong>, e com o valor de mercado aproximado em <strong>{contractData?.valor_veiculo_formatted || '[Valor]'}</strong>.</p>
                  <p style={{ margin: window.innerWidth < 640 ? '5px 0' : '10px 0', textAlign: 'justify' }}>Parágrafo único. O presente contrato é acompanhado de um laudo de vistoria, que descreve o veículo e o seu estado de conservação no momento em que o mesmo foi entregue ao LOCATÁRIO.</p>

                  <h3 style={{ margin: window.innerWidth < 640 ? '15px 0 8px 0' : '20px 0 10px 0', fontWeight: 'bold', fontSize: window.innerWidth < 640 ? '11px' : '12px' }}>CLÁUSULA 2ª – DO VALOR DO ALUGUEL</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>O valor da diária do aluguel, livremente ajustado pelas partes, é de <strong>{contractData?.valor_diaria_formatted || '[Valor da Diária]'}</strong>. O valor total da locação é de <strong>{contractData?.valor_total_formatted || '[Valor Total]'}</strong> para o período estabelecido.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. O LOCATÁRIO deverá efetuar o pagamento do valor acordado, por meio de pix, utilizando a chave 17909442000158, ou em espécie, ou cartão.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. Em caso de atraso no pagamento do aluguel, será aplicada multa de 5% (cinco por cento), sobre o valor devido, bem como juros de mora de 3% (três por cento) ao mês, mais correção monetária, apurada conforme variação do IGP-M no período.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 3º. O LOCATÁRIO, não vindo a efetuar o pagamento do aluguel por um período de atraso superior à 7 (sete) dias, fica sujeito a ter a posse do veículo configurada como Apropriação Indébita, implicando também a possibilidade de adoção de medidas judiciais, inclusive a Busca e Apreensão do veículo e/ou lavratura de Boletim de Ocorrência, cabendo ao LOCATÁRIO ressarcir a LOCADORA das despesas oriundas da retenção indevida do bem, arcando ainda com as despesas judiciais e/ou extrajudiciais que a LOCADORA venha a ter para efetuar a busca, apreensão e efetiva reintegração da posse do veículo.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 4º. Será de responsabilidade do LOCATÁRIO as despesas referentes à utilização do veículo.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 5º. O valor do aluguel firmado neste contrato será reajustado a cada 12 (doze) meses, tendo como base o índice IGP. Em caso de falta deste índice, o reajuste do valor da locação terá por base a média da variação dos índices inflacionários do ano corrente ao da execução da locação.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 3ª – DO PRAZO DO ALUGUEL</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>O prazo de locação do referido veículo é de <strong>{contractData?.data_locacao_formatted || '[Data Início]'} a {contractData?.data_entrega_formatted || '[Data Fim]'}</strong>.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Ao final do prazo estipulado, caso as partes permaneçam inertes, a locação prorrogar-se-á automaticamente por tempo indeterminado.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. Caso a LOCADORA não queira prorrogar a locação ao terminar o prazo estipulado neste contrato, e o referido veículo não for devolvido, será cobrado o valor do aluguel proporcional aos dias de atraso acumulado de multa diária de <strong>{contractData?.valor_diaria_formatted || '[Valor da Diária]'}</strong>.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 3º. Finda a locação, o LOCATÁRIO deverá devolver o veículo nas mesmas condições em que recebeu, salvo os desgastes decorrentes do uso normal, sob pena de indenização por perdas e danos a ser apurada.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 4ª – DO COMBUSTÍVEL</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>O veículo será entregue ao LOCATÁRIO com um tanque de combustível completo, e sua quantidade será marcada no laudo de vistoria no momento da retirada.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Ao final do prazo estipulado, o LOCATÁRIO deverá devolver o veículo à LOCADORA com o tanque de combustível completo.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. Caso não ocorra o cumprimento do parágrafo anterior, será cobrado o valor correspondente a leitura do marcador em oitavos, com base em tabela própria, e o valor do litro será informado no momento da retirada pela LOCADORA.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 3º. Caso seja constatado a utilização de combustível adulterado, o LOCATÁRIO responderá pelo mesmo e pelos danos decorrentes de tal utilização.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 4º. Fica desde já acordado que o LOCATÁRIO não terá direito a ressarcimento caso devolva o veículo com uma quantidade de combustível superior a que recebeu.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 5ª – DA LIMPEZA</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>O veículo será entregue ao LOCATÁRIO limpo e deverá ser devolvido à LOCADORA nas mesmas condições higiênicas que foi retirado.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Caso o veículo seja devolvido sujo, interna ou externamente, será cobrada uma taxa de lavagem simples ou especial, dependendo do estado do veículo na devolução.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. Caso haja a necessidade de lavagem especial, será cobrada, além da taxa de lavagem, o valor mínimo de (uma) diária de locação, ou quantas diárias forem necessárias até a disponibilização do veículo para locação, limitado a 5 (cinco) diárias do veículo com base na tarifa vigente.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 6ª – DA UTILIZAÇÃO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Deverá também o LOCATÁRIO utilizar o veículo alugado sempre de acordo com os regulamentos estabelecidos pelo Conselho Nacional de Trânsito (CONTRAN) e pelo Departamento Estadual de Trânsito (DETRAN).</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. A utilização do veículo de forma diferente do descrito acima estará sujeita à cobrança de multa, assim como poderá a LOCADORA dar por rescindido o presente contrato independente de qualquer notificação, e sem maiores formalidades poderá também proceder com o recolhimento do veículo sem que seja ensejada qualquer pretensão para ação indenizatória, reparatória ou compensatória pelo LOCATÁRIO.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 3º. Qualquer modificação no veículo só poderá ser feita com a autorização expressa da LOCADORA.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 4º. O LOCATÁRIO declara estar ciente que quaisquer danos causados, materiais ou pessoais, decorrente da utilização do veículo ora locado, será de sua responsabilidade.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 7ª – RESTRIÇÃO TERRITORIAL</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>O LOCATÁRIO se compromete a utilizar o veículo exclusivamente dentro do território nacional brasileiro, sendo expressamente proibida sua saída para qualquer outro país. O descumprimento desta cláusula implicará em multa de R$ 280,00 (duzentos e oitenta reais) e rescisão imediata do presente contrato, sem prejuízo das demais medidas legais cabíveis.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 8ª – DAS MULTAS E INFRAÇÕES</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>As multas ou quaisquer outras infrações às leis de trânsito, cometidas durante o período da locação do veículo, serão de responsabilidade do LOCATÁRIO, devendo ser liquidadas quando da notificação pelos órgãos competentes ou no final do contrato, o que ocorrer primeiro.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Em caso de apreensão do veículo, serão cobradas do LOCATÁRIO todas as despesas de serviço dos profissionais envolvidos para liberação do veículo alugado, assim como todas as taxas cobradas pelos órgãos competentes, e também quantas diárias forem necessárias até a disponibilização do veículo para locação.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. O LOCATÁRIO declara-se ciente e concorda que se ocorrer qualquer multa ou infração de trânsito durante a vigência deste contrato, seu nome poderá ser indicado pela LOCADORA junto ao Órgão de Trânsito autuante, na qualidade de condutor do veículo, tendo assim a pontuação recebida transferida para sua carteira de habilitação.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 3º. A LOCADORA poderá preencher os dados relativos à "apresentação do Condutor", previsto na Resolução 404/12 do CONTRAN, caso tenha sido lavrada autuação por infrações de trânsito enquanto o veículo esteve em posse e responsabilidade do LOCATÁRIO, situação na qual a LOCADORA apresentará para o Órgão de Trânsito competente a cópia do presente contrato celebrado com o LOCATÁRIO.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 4º. Descabe qualquer discussão sobre a procedência ou improcedência das infrações de trânsito aplicadas, e poderá o LOCATÁRIO, a seu critério e às suas expensas, recorrer das multas, junto ao Órgão de Trânsito competente, o que não o eximirá do pagamento do valor da multa, mas lhe dará o direito ao reembolso, caso o recurso seja julgado procedente.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 9ª – DA VEDAÇÃO À SUBLOCAÇÃO E EMPRÉSTIMO DO VEÍCULO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Será permitido o uso do veículo objeto do presente contrato, apenas pelo LOCATÁRIO, sendo vedada, no todo ou em parte, a sublocação, transferência, empréstimo, comodato ou cessão da locação, seja a qualquer título, sem expressa anuência da LOCADORA, sob pena de imediata rescisão, aplicação de multa e de demais penalidades contratuais e legais cabíveis.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Parágrafo único. Ocorrendo a utilização do veículo por terceiros com a concordância do LOCATÁRIO, este se responsabilizará por qualquer ação civil ou criminal que referida utilização possa gerar, isentando assim a LOCADORA de qualquer responsabilidade, ou ônus.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 10ª – DA MANUTENÇÃO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>A manutenção do veículo, referente a troca das peças oriundas do desgaste natural de sua utilização, é de responsabilidade do LOCATÁRIO, sem ônus para a LOCADORA.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Parágrafo único. Se durante o período da manutenção o LOCATÁRIO não dispor do bem, ou de outro de categoria igual ou similar, terá desconto no aluguel, proporcional ao período de manutenção.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 11ª – DA UTILIZAÇÃO DO SEGURO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Ocorrendo a necessidade da utilização do seguro veicular, registrado em nome da LOCADORA, devido à perda, extravio, furto, roubo, destruição parcial ou total, ou colisão do veículo por ora locado, fica desde já estipulada indenização devida pelo LOCATÁRIO que deverá, para efeito de cobertura do valor da franquia do seguro veicular, pagar à LOCADORA o valor correspondente a 10% da tabela FIPE do veículo no dia.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Parágrafo único. O LOCATÁRIO declara estar ciente de que a locação foi realizada sem a contratação de seguro veicular, assumindo, assim, total responsabilidade civil e material por quaisquer danos, perdas, furtos, roubos, destruição, sinistros ou acidentes ocorridos com o veículo durante o período de vigência deste contrato, obrigando-se a ressarcir integralmente a LOCADORA em todas essas situações, isentando-a de quaisquer ônus, indenizações ou coberturas decorrentes da ausência de seguro.</p>
                  <p style={{ marginTop: '30px', textAlign: 'left' }}>ASS.________________________________________________________</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 12ª – DOS DEVERES DO LOCATÁRIO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Sem prejuízo de outras disposições deste contrato, constituem obrigações do LOCATÁRIO:</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>I – pagar o aluguel e os encargos da locação, legal ou contratualmente exigíveis, no prazo estipulado;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>II – usar o veículo como foi convencionado, de acordo com a sua natureza e com o objetivo a que se destina;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>III – cuidar e zelar do veículo como se fosse sua propriedade;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>IV – restituir o veículo, no final da locação, no estado em que o recebeu, conforme o laudo de vistoria, salvo as deteriorações decorrentes do seu uso normal;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>V – levar imediatamente ao conhecimento da LOCADORA o surgimento de qualquer dano, ou ocorrência, cuja reparação, e ou indenização, a esta enquadre;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>VI – reparar rapidamente os danos sob sua responsabilidade;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>VII – não modificar a forma interna ou externa do veículo sem o consentimento prévio e por escrito da LOCADORA.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 13ª – DOS DEVERES DA LOCADORA</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Sem prejuízo de outras disposições deste contrato, constituem obrigações da LOCADORA:</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>I – entregar ao LOCATÁRIO o veículo alugado em estado de servir ao uso a que se destina;</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>II – ser integralmente responsável pelos problemas, defeitos e vícios anteriores à locação.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 14ª – DA GARANTIA</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>O cumprimento das obrigações previstas neste contrato, inclusive o pagamento pontual do aluguel, estará garantido por caução dada em dinheiro, perfazendo o montante de {contractData.valor_caucao_formatted} {contractData.valor_caucao_extenso}, entregue à LOCADORA no ato de assinatura deste contrato.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Ao final da locação, tendo sido todas as obrigações devidamente cumpridas, o LOCATÁRIO estará autorizado a levantar a respectiva soma.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. A critério das partes, o valor dado como caução poderá ser revertido para o pagamento de aluguéis devidos.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 15ª – DA RESCISÃO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>As partes poderão rescindir o contrato unilateralmente, sem apresentação de justificativa.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Parágrafo único. Em cumprimento ao princípio da boa-fé, as partes se comprometem a informar uma à outra qualquer fato que possa porventura intervir na relação jurídica formalizada através do presente contrato.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 16ª – DAS PENALIDADES</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>A parte que violar as obrigações previstas neste contrato se sujeitará ao pagamento de indenização e ressarcimento pelas perdas, danos, lucros cessantes, danos indiretos e quaisquer outros prejuízos patrimoniais ou morais percebidos pela outra parte em decorrência deste descumprimento, sem prejuízo de demais penalidades legais ou contratuais cabíveis.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 1º. Caso ocorra uma violação, este contrato poderá ser rescindido de pleno direito pela parte prejudicada, sem a necessidade aviso prévio.</p>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>§ 2º. Ocorrendo uma tolerância de uma das partes em relação ao descumprimento das cláusulas contidas neste instrumento não se configura em renúncia ou alteração da norma infringida.</p>

                  <h3 style={{ margin: '20px 0 10px 0', fontWeight: 'bold' }}>CLÁUSULA 17ª – DO FORO</h3>
                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Fica desde já eleito o foro da comarca de Naviraí para serem resolvidas eventuais pendências decorrentes deste contrato.</p>

                  <p style={{ margin: '10px 0', textAlign: 'justify' }}>Por estarem assim certos e ajustados, firmam os signatários este instrumento em 02 (duas) vias de igual teor e forma.</p>

                  {contractData.observacoes && (
                    <div style={{ margin: '20px 0' }}>
                      <h3 style={{ fontWeight: 'bold' }}>OBSERVAÇÕES:</h3>
                      <p style={{ margin: '10px 0', textAlign: 'justify' }}>{contractData.observacoes}</p>
                    </div>
                  )}

                  <div style={{ marginTop: '80px' }}></div>

                  <div className="signature-section" style={{ marginTop: '60px' }}>
                    <p style={{ margin: '10px 0' }}>Naviraí, {contractData?.data_atual_formatted || '[Data Atual]'}</p>

                    <div style={{ marginTop: '40px' }}>
                      <div style={{ textAlign: 'center', marginBottom: '40px' }}>
                        <div style={{ borderTop: '1px solid black', paddingTop: '5px', marginTop: '20px', display: 'inline-block', minWidth: '300px' }}>
                          <strong>LOCADORA</strong><br />
                          João Roberto dos Santos de Oliveira<br />
                          neste ato representando a pessoa jurídica<br />
                          L dos Santos de Oliveira
                        </div>
                      </div>

                      <div style={{ textAlign: 'center' }}>
                        <div style={{ borderTop: '1px solid black', paddingTop: '5px', marginTop: '20px', display: 'inline-block', minWidth: '300px' }}>
                          <strong>LOCATÁRIO</strong><br />
                          {contractData.cliente_nome}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Termo de Ciência sobre o Uso de Câmeras de Monitoramento Veicular */}
                  <div className="camera-term-page" style={{ pageBreakBefore: 'always', marginTop: '48px', paddingTop: '24px', borderTop: '2px dashed #cbd5e1' }}>
                    <h2 style={{ textAlign: 'center', fontSize: '15px', fontWeight: 'bold', marginBottom: '16px', textTransform: 'uppercase' }}>
                      TERMO DE CIÊNCIA SOBRE O USO DE CÂMERAS DE MONITORAMENTO VEICULAR
                    </h2>

                    <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '16px', fontSize: '11px' }}>
                      <tbody>
                        <tr>
                          <td style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 'bold', width: '30%' }}>EMPRESA:</td>
                          <td style={{ border: '1px solid #000', padding: '6px 8px' }}>L DOS SANTOS DE OLIVEIRA LTDA (Oliveira Veículos)</td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 'bold' }}>CNPJ:</td>
                          <td style={{ border: '1px solid #000', padding: '6px 8px' }}>17.909.442/0001-58</td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 'bold' }}>MOTORISTA / LOCATÁRIO:</td>
                          <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{contractData?.cliente_nome || '________________________________________________'}</td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 'bold' }}>{contractData?.cliente_tipo_doc || 'CPF'}:</td>
                          <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{contractData?.cliente_cpf_cnpj || '________________________________________________'}</td>
                        </tr>
                        <tr>
                          <td style={{ border: '1px solid #000', padding: '6px 8px', fontWeight: 'bold' }}>PLACA DO VEÍCULO:</td>
                          <td style={{ border: '1px solid #000', padding: '6px 8px' }}>{contractData?.veiculo_placa || '____________________'} ({contractData?.veiculo_marca || ''} {contractData?.veiculo_modelo || ''})</td>
                        </tr>
                      </tbody>
                    </table>

                    <h3 style={{ margin: '14px 0 6px 0', fontWeight: 'bold' }}>1. DA CIÊNCIA DO MONITORAMENTO</h3>
                    <p style={{ margin: '6px 0', textAlign: 'justify' }}>
                      Declaro estar ciente de que o veículo utilizado para o desempenho das minhas atividades profissionais ou locação está equipado com sistema de monitoramento por câmeras, podendo realizar captação e gravação de imagens do ambiente interno da cabine e da área externa do veículo, conforme a configuração dos equipamentos instalados.
                    </p>

                    <h3 style={{ margin: '14px 0 6px 0', fontWeight: 'bold' }}>2. DA FINALIDADE DO MONITORAMENTO</h3>
                    <p style={{ margin: '6px 0', textAlign: 'justify' }}>
                      Estou ciente de que o sistema de videomonitoramento tem como objetivos:
                    </p>
                    <ul style={{ margin: '6px 0 10px 20px', paddingLeft: '12px', listStyleType: 'disc' }}>
                      <li>Promover maior segurança durante as viagens e atividades profissionais;</li>
                      <li>Prevenir acidentes e identificar situações de risco;</li>
                      <li>Proteger o patrimônio da empresa, dos motoristas e de terceiros;</li>
                      <li>Acompanhar as condições de condução do veículo;</li>
                      <li>Auxiliar na apuração de ocorrências e incidentes;</li>
                      <li>Contribuir para a melhoria da operação e da segurança no trânsito.</li>
                    </ul>

                    <h3 style={{ margin: '14px 0 6px 0', fontWeight: 'bold' }}>3. DO TRATAMENTO DAS IMAGENS</h3>
                    <p style={{ margin: '6px 0', textAlign: 'justify' }}>
                      Estou ciente de que as imagens captadas poderão ser transmitidas e armazenadas em plataforma de monitoramento, com acesso restrito às pessoas autorizadas pela empresa, sendo utilizadas exclusivamente para finalidades legítimas relacionadas à segurança, à gestão da frota e às atividades profissionais, observando a legislação aplicável, especialmente a Lei Geral de Proteção de Dados Pessoais (LGPD – Lei nº 13.709/2018).
                    </p>

                    <h3 style={{ margin: '14px 0 6px 0', fontWeight: 'bold' }}>4. DA DECLARAÇÃO DE CIÊNCIA</h3>
                    <p style={{ margin: '6px 0', textAlign: 'justify' }}>
                      Declaro que recebi as informações sobre a existência e a finalidade do sistema de videomonitoramento instalado no veículo que utilizo, tive oportunidade de esclarecer minhas dúvidas e estou ciente de que poderei ser filmado durante a utilização do veículo.
                    </p>
                    <p style={{ margin: '8px 0', textAlign: 'justify' }}>
                      Por estar ciente das informações acima, assino o presente documento.
                    </p>

                    <p style={{ margin: '18px 0 12px 0' }}>
                      <strong>LOCAL E DATA:</strong> Naviraí - MS, {contractData?.data_atual_formatted || '____/____/________'}
                    </p>

                    <div className="signature-section" style={{ marginTop: '36px' }}>
                      <div style={{ textAlign: 'center', marginBottom: '36px' }}>
                        <div style={{ borderTop: '1px solid black', paddingTop: '5px', marginTop: '20px', display: 'inline-block', minWidth: '320px' }}>
                          <strong>ASSINATURA DO MOTORISTA / LOCATÁRIO</strong><br />
                          {contractData?.cliente_nome || ''}
                        </div>
                      </div>

                      <div style={{ textAlign: 'center' }}>
                        <div style={{ borderTop: '1px solid black', paddingTop: '5px', marginTop: '20px', display: 'inline-block', minWidth: '320px' }}>
                          <strong>ASSINATURA DO REPRESENTANTE DA EMPRESA</strong><br />
                          L dos Santos de Oliveira Ltda
                        </div>
                      </div>
                    </div>

                    <p style={{ marginTop: '24px', fontSize: '10px', textAlign: 'justify', color: '#333' }}>
                      <strong>Observação:</strong> Este termo registra a ciência do motorista e não substitui a avaliação da base legal e das demais obrigações aplicáveis ao tratamento de imagens e, quando houver, áudio, nos termos da LGPD. Recomenda-se validação pelo departamento jurídico da empresa.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    )}
      {/* Modal de Renovação Rápida */}
      {renewLocacao && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 text-white space-y-4 shadow-2xl">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-amber-400" />
                Renovar Locação #{renewLocacao.id}
              </h3>
              <button onClick={() => setRenewLocacao(null)} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <p className="text-xs text-slate-300">
              Cliente: <strong>{renewLocacao.cliente_nome}</strong> • Devolução atual: <strong>{formatDate(renewLocacao.data_entrega)}</strong>
            </p>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Quantos dias adicionais?</label>
              <input
                type="number"
                min={1}
                value={renewDias}
                onChange={(e) => setRenewDias(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white"
              />
              <p className="text-xs text-emerald-400 mt-2">
                Adicional: <strong>+{formatCurrency(renewDias * Number(renewLocacao.valor_diaria || 0))}</strong> (diária {formatCurrency(Number(renewLocacao.valor_diaria || 0))})
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setRenewLocacao(null)} className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold">Cancelar</button>
              <button onClick={handleConfirmRenew} disabled={isRenewing} className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-black disabled:opacity-50">
                {isRenewing ? 'Salvando...' : 'Confirmar Renovação'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Rastreador de Multas */}
      {showMultaModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 text-white space-y-4 shadow-2xl">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                Rastrear Condutor de Multa
              </h3>
              <button onClick={() => setShowMultaModal(false)} className="text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Placa do Veículo</label>
                <input
                  type="text"
                  placeholder="Ex: RTX7H48"
                  value={multaPlaca}
                  onChange={(e) => setMultaPlaca(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white uppercase text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Data da Infração</label>
                <input
                  type="date"
                  value={multaData}
                  onChange={(e) => setMultaData(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-sm"
                />
              </div>
            </div>
            <button
              onClick={handleBuscarMulta}
              disabled={buscandoMulta}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-black text-xs disabled:opacity-50"
            >
              {buscandoMulta ? 'Buscando...' : 'Identificar Condutor'}
            </button>
            {multaResultado && (
              <div className={`p-3 rounded-xl border text-xs space-y-1.5 ${multaResultado.encontrado ? 'bg-emerald-950/50 border-emerald-500/40' : 'bg-rose-950/40 border-rose-500/40'}`}>
                {multaResultado.encontrado ? (
                  <>
                    <div className="font-bold text-emerald-300">Condutor encontrado — Contrato #{multaResultado.locacao.id}</div>
                    <div>👤 <strong>{multaResultado.cliente?.nome || 'Cliente'}</strong> ({multaResultado.cliente?.documento || '-'})</div>
                    <div>📱 {multaResultado.cliente?.celular || '-'}</div>
                    <div>🚗 {multaResultado.veiculo.marca} {multaResultado.veiculo.modelo} ({multaResultado.veiculo.placa})</div>
                    <div>📅 {formatDate(multaResultado.locacao.data_locacao)} a {formatDate(multaResultado.locacao.data_entrega)}</div>
                    {multaResultado.cliente?.celular && (
                      <a
                        href={`https://wa.me/55${String(multaResultado.cliente.celular).replace(/\D/g, '').replace(/^55/, '')}?text=${encodeURIComponent(`Olá ${multaResultado.cliente.nome}, aqui é da Oliveira Veículos. Recebemos uma notificação de multa do veículo ${multaResultado.veiculo.placa} na data ${formatDate(multaData)} (Contrato #${multaResultado.locacao.id}). Precisamos fazer a indicação do condutor.`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                      >
                        <Share2 className="h-3.5 w-3.5" /> Cobrar no WhatsApp
                      </a>
                    )}
                  </>
                ) : (
                  <div className="text-rose-300">{multaResultado.erro}</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal de Pagamento PIX */}
      {showPixModal && pixLocacao && (
        <PixModal
          isOpen={showPixModal}
          onClose={() => {
            setShowPixModal(false);
            setPixLocacao(null);
          }}
          valor={pixLocacao.valor_total || 0}
          descricao={`Locação #${pixLocacao.id} - ${pixLocacao.cliente_nome}`}
          referenciaId={pixLocacao.id}
          nomeCliente={pixLocacao.cliente_nome}
          chavePix={configEmpresa?.chave_pix || '17909442000158'}
          tipoChavePix={configEmpresa?.tipo_chave_pix || 'CNPJ'}
          titularPix={configEmpresa?.titular_pix || 'L DOS SANTOS DE OLIVEIRA LTDA'}
          cidadePix={configEmpresa?.cidade_pix || 'NAVIRAI'}
          whatsapp={configEmpresa?.whatsapp || '5567996229840'}
        />
      )}
    </div>
  );
}
