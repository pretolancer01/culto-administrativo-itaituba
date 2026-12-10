package io.github.pretolancer01.cultoadm;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.Settings;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Culto Administrativo para Android.
 * O app abre o sistema publicado no GitHub Pages: as telas se atualizam sozinhas a cada publicação.
 * Este "casco" só muda raramente; quando muda, o próprio app oferece baixar a versão nova do GitHub.
 */
public class MainActivity extends Activity {
    static final String HOST = "pretolancer01.github.io";
    static final String HOME = "https://" + HOST + "/culto-administrativo-itaituba/";
    static final String RELEASES = "https://github.com/pretolancer01/culto-administrativo-itaituba/releases/";
    private static final int ESCOLHER_ARQUIVO = 41;

    private WebView web;
    private ValueCallback<Uri[]> escolha;

    // ---------- Atualização do app (baixa o APK novo do GitHub e abre o instalador) ----------
    private long baixando = -1;
    private File apkNovo;
    private String[] pendente; // {url, código} esperando a permissão de instalar
    private final BroadcastReceiver fimDownload = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            long id = i.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
            if (id != baixando) return;
            baixando = -1;
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            boolean ok = false;
            try (Cursor cur = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (cur != null && cur.moveToFirst())
                    ok = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL;
            }
            avisarJs(ok ? "instalar" : "erro");
            if (ok) instalar();
            else Toast.makeText(MainActivity.this, "Não foi possível baixar a atualização. Tente de novo com internet.", Toast.LENGTH_LONG).show();
        }
    };

    private void avisarJs(String estado) {
        runOnUiThread(() -> web.evaluateJavascript("window.dispatchEvent(new CustomEvent('culto:apk',{detail:'" + estado + "'}))", null));
    }

    private boolean podeInstalar() {
        return getPackageManager().canRequestPackageInstalls();
    }

    void baixarAtualizacao(String url, String codigo) {
        if (!url.startsWith(RELEASES)) return; // só do repositório oficial
        if (!podeInstalar()) {
            pendente = new String[]{url, codigo};
            Toast.makeText(this, "Permita que o Culto Adm. instale atualizações e volte para o app.", Toast.LENGTH_LONG).show();
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        if (baixando != -1) return;
        String nome = "CultoAdministrativo-" + codigo.replaceAll("[^0-9]", "") + ".apk";
        apkNovo = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), nome);
        if (apkNovo.exists()) apkNovo.delete();
        DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url))
                .setTitle("Atualização do Culto Administrativo")
                .setDescription("Baixando a versão " + codigo)
                .setMimeType("application/vnd.android.package-archive")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, nome);
        baixando = ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
        avisarJs("baixando");
    }

    private void instalar() {
        if (apkNovo == null || !apkNovo.exists()) return;
        Uri u = FileProvider.getUriForFile(this, getPackageName() + ".arquivos", apkNovo);
        startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private void limparApksAntigos() {
        File d = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        File[] fs = d == null ? null : d.listFiles();
        if (fs != null) for (File f : fs) if (f.getName().endsWith(".apk")) f.delete();
    }

    long codigoVersao() {
        try {
            android.content.pm.PackageInfo p = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    String versao() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle estado) {
        super.onCreate(estado);
        // a tela não apaga enquanto o app está aberto (leitura no púlpito, decisões no culto)
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xFFFDEFDF);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100); // o sistema já usa letra grande
        s.setUserAgentString(s.getUserAgentString() + " CultoAndroid/" + versao());

        web.addJavascriptInterface(new Ponte(), "CultoNative");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (escolha != null) escolha.onReceiveValue(null);
                escolha = cb;
                try {
                    startActivityForResult(p.createIntent(), ESCOLHER_ARQUIVO);
                } catch (Exception e) {
                    escolha = null;
                    return false;
                }
                return true;
            }
        });

        IntentFilter f = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(fimDownload, f, Context.RECEIVER_EXPORTED);
        else registerReceiver(fimDownload, f);
        limparApksAntigos();

        if (estado != null) web.restoreState(estado);
        else web.loadUrl(HOME);
    }

    @Override
    protected void onActivityResult(int pedido, int resultado, Intent dados) {
        if (pedido == ESCOLHER_ARQUIVO && escolha != null) {
            escolha.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultado, dados));
            escolha = null;
            return;
        }
        super.onActivityResult(pedido, resultado, dados);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        if (pendente != null && podeInstalar()) {
            String[] p = pendente;
            pendente = null;
            baixarAtualizacao(p[0], p[1]);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(fimDownload); } catch (Exception ignored) { }
        if (web != null) web.destroy();
        super.onDestroy();
    }

    class Cliente extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/culto-administrativo-itaituba")) return false;
            // Outros links (download do APK, WhatsApp, sites) abrem no app certo do celular
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception e) {
                Toast.makeText(MainActivity.this, "Nenhum app para abrir este link", Toast.LENGTH_SHORT).show();
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
            if (!req.isForMainFrame()) return;
            // Sem internet e sem cópia guardada: mostra um aviso com botão de tentar de novo
            v.loadDataWithBaseURL(null,
                    "<html><head><meta name='viewport' content='width=device-width,initial-scale=1'></head>"
                            + "<body style='font-family:sans-serif;background:#fdefdf;color:#2b1d0e;display:flex;align-items:center;justify-content:center;min-height:90vh;text-align:center;font-size:20px'>"
                            + "<div><p><b>Sem conexão</b></p><p>Ligue a internet para abrir o Culto Administrativo pela primeira vez.</p>"
                            + "<p><a href='" + HOME + "' style='display:inline-block;background:#784301;color:#fff;padding:14px 24px;border-radius:12px;text-decoration:none'>Tentar de novo</a></p></div></body></html>",
                    "text/html", "utf-8", null);
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            recreate();
            return true;
        }
    }

    // ---------- Ponte chamada pelo sistema (js/nativo.js) ----------
    class Ponte {
        @JavascriptInterface
        public String info() {
            try {
                return new JSONObject().put("app", "android").put("versao", versao()).put("codigo", codigoVersao()).toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void downloadUpdate(String url, String codigo) {
            runOnUiThread(() -> baixarAtualizacao(url, codigo));
        }

        @JavascriptInterface
        public void print(String titulo) {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                String nome = (titulo == null || titulo.isEmpty()) ? "Culto Administrativo" : titulo;
                pm.print(nome, web.createPrintDocumentAdapter(nome), new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
            });
        }

        @JavascriptInterface
        public void saveFile(String nome, String tipo, String conteudo) {
            try {
                File dir = new File(getCacheDir(), "compartilhar");
                dir.mkdirs();
                String seguro = nome.replaceAll("[^\\p{L}\\p{N} ._-]", "_");
                File f = new File(dir, seguro);
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(conteudo.getBytes(StandardCharsets.UTF_8));
                }
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".arquivos", f);
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType(tipo == null || tipo.isEmpty() ? "application/octet-stream" : tipo);
                i.putExtra(Intent.EXTRA_STREAM, uri);
                i.putExtra(Intent.EXTRA_SUBJECT, seguro);
                i.setClipData(ClipData.newRawUri(seguro, uri));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(Intent.createChooser(i, "Salvar ou enviar " + seguro)));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Não foi possível salvar o arquivo", Toast.LENGTH_LONG).show());
            }
        }
    }
}
