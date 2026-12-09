// Ponte com o app Android (APK) e instalação no celular.
// No navegador comum tudo aqui fica desligado, e o sistema funciona igual.
const REPO = 'pretolancer01/culto-administrativo-itaituba';
export const LINK = 'https://pretolancer01.github.io/culto-administrativo-itaituba/#instalar';
export const APK = `https://github.com/${REPO}/releases/latest/download/CultoAdministrativo.apk`;
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const CHAVE_CHECAGEM = 'culto-adm-apk-checagem';

export const N = (typeof window !== 'undefined' && window.CultoNative) || null;
export const nativo = !!N;
export const infoApp = () => { try { return JSON.parse(N.info()); } catch { return null; } };

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
export const ios = /iPhone|iPad|iPod/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const android = /Android/.test(ua);
const iosSafari = ios && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
export const instalado = () => nativo || navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// Computador (Chrome/Edge): botão "Instalar" do próprio navegador
let pedidoInstalar = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalar = e; });
export async function instalarNoNavegador() {
  if (!pedidoInstalar) return false;
  pedidoInstalar.prompt();
  await pedidoInstalar.userChoice.catch(() => {});
  pedidoInstalar = null;
  return true;
}

const ICONE_COMPARTILHAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-label="Compartilhar" style="vertical-align:-5px"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

// Conteúdo da janela "Instalar no celular", conforme o aparelho
export function corpoInstalar() {
  if (nativo) return '<p>Você já está usando o aplicativo. As telas se atualizam sozinhas.</p>';
  if (ios && iosSafari) return `<ol class="inst-passos">
      <li>Toque em <b>Compartilhar</b> ${ICONE_COMPARTILHAR} na barra do Safari.<br><small>No iOS 26, toque antes em <b>⋯</b>.</small></li>
      <li>Role e escolha <b>Adicionar à Tela de Início</b>.</li>
      <li>Toque em <b>Adicionar</b>. O ícone do Culto Adm. aparece na tela inicial.</li>
    </ol>
    <p class="dica">Depois, abra sempre pelo ícone. As atualizações chegam sozinhas.</p>`;
  if (ios) return `<p>No iPhone, o ícone só pode ser criado pelo <b>Safari</b>. Copie o link e cole no Safari.</p>
    <p><button type="button" class="btn btn-primario btn-grande" data-copiar-link>Copiar o link</button></p>`;
  if (android) return `<p>Baixe o aplicativo para Android (menos de 1 MB).</p>
    <p><a class="btn btn-primario btn-grande" href="${APK}" data-apk>⬇️ Baixar o app (APK)</a></p>
    <ol class="inst-passos">
      <li>Quando terminar, toque no arquivo <b>CultoAdministrativo.apk</b>.</li>
      <li>Se o Android pedir, toque em <b>Configurações</b> e permita <b>instalar apps desta fonte</b>.</li>
      <li>Toque em <b>Instalar</b> e depois em <b>Abrir</b>.</li>
    </ol>
    <p class="dica">Quando sair uma versão nova do app, ele mesmo avisa: é só tocar em <b>Atualizar</b>.</p>`;
  return `${pedidoInstalar ? '<p><button type="button" class="btn btn-primario btn-grande" data-instalar-pc>💻 Instalar neste computador</button></p>' : ''}
    <p>No celular ou tablet, abra este endereço:</p>
    <p class="codigo-link">${LINK.replace('https://', '')}</p>
    <p><button type="button" class="btn" data-copiar-link>Copiar o link</button></p>
    <p class="dica">Android: baixa o aplicativo. iPhone/iPad: mostra como colocar o ícone na tela inicial.</p>`;
}

// ---------- Atualização do app Android ----------
export async function procurarAtualizacao({ forcar = false } = {}) {
  const info = infoApp();
  if (!info?.codigo || !navigator.onLine) return null;
  try {
    if (!forcar && Date.now() - (+localStorage.getItem(CHAVE_CHECAGEM) || 0) < 6 * 3600e3) return null;
    localStorage.setItem(CHAVE_CHECAGEM, Date.now());
  } catch { /* sem armazenamento: segue */ }
  const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  if (!r.ok) throw new Error('Não foi possível consultar as versões agora.');
  const j = await r.json();
  const codigo = +(/android-v[\d.]*\.(\d+)$/.exec(j.tag_name || '') || [])[1] || 0;
  const apk = (j.assets || []).find(a => a.name === 'CultoAdministrativo.apk');
  if (!apk || codigo <= info.codigo) return { nova: false, codigo: info.codigo, versao: info.versao };
  return { nova: true, codigo, url: apk.browser_download_url };
}
export const baixarAtualizacao = u => { try { N.downloadUpdate(u.url, String(u.codigo)); return true; } catch { return false; } };

// ---------- Impressão e arquivos dentro do app ----------
export function imprimirNoApp(titulo) { if (!nativo) return false; try { N.print(titulo); return true; } catch { return false; } }
export function salvarNoApp(nome, tipo, conteudo) { if (!nativo) return false; try { N.saveFile(nome, tipo, conteudo); return true; } catch { return false; } }
