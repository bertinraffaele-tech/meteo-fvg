package it.mandimeteo.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/** Mostra l'app web pubblicata, così si aggiorna da sola; se non si carica usa la copia contenuta nell'APK. I dati OSMER li legge sempre il telefono, senza passare da GitHub. */
public class MainActivity extends Activity {
  // Dominio riservato (.invalid): non esiste in rete, risponde solo questa app.
  static final String HOST = "app.meteofvg.invalid", ORIGIN = "https://" + HOST + "/", OSMER = "https://dev.meteo.fvg.it/",
      SITE = "https://bertinraffaele-tech.github.io/", WEB = SITE + "meteo-fvg/";
  static final Map<String, String> TYPES = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json",
      "webmanifest", "application/manifest+json", "png", "image/png", "webp", "image/webp", "woff2", "font/woff2", "txt", "text/plain");
  private WebView web;
  private GeolocationPermissions.Callback geo;
  private String geoOrigin;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(Color.rgb(0x10, 0x24, 0x3e));
    root.addView(web);
    // Da Android 15 le app arrivano fin sotto le barre di sistema: lascio il margine giusto.
    if (Build.VERSION.SDK_INT >= 30) root.setOnApplyWindowInsetsListener((v, in) -> {
      android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
      v.setPadding(b.left, b.top, b.right, b.bottom);
      return WindowInsets.CONSUMED;
    });
    setContentView(root);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setGeolocationEnabled(true);
    s.setAllowFileAccess(false); s.setAllowContentAccess(false);
    // Dice alla pagina che si trova nell'APK e quindi può chiedere i dati OSMER a ORIGIN/osmer/.
    web.addJavascriptInterface(new Object() { @JavascriptInterface public int versione() { return 2; } }, "MandiAPK");
    ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) { return HOST.equals(r.getUrl().getHost()) ? serve(r.getUrl()) : null; }
    });
    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return HOST.equals(r.getUrl().getHost()) ? serve(r.getUrl()) : null; }
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        if (HOST.equals(r.getUrl().getHost()) || r.getUrl().toString().startsWith(WEB)) return false;
        if ("https".equals(r.getUrl().getScheme())) try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
        return true;
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) spare(v, r.getUrl()); }
      @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) { if (r.isForMainFrame()) spare(v, r.getUrl()); }
      private void spare(WebView v, Uri u) { if (!HOST.equals(u.getHost())) v.post(() -> v.loadUrl(ORIGIN + "index.html")); }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
        if (!ORIGIN.startsWith(origin) && !SITE.startsWith(origin)) { cb.invoke(origin, false, false); return; }
        if (allowed()) { cb.invoke(origin, true, false); return; }
        geo = cb; geoOrigin = origin;
        requestPermissions(new String[] { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }, 1);
      }
    });
    web.loadUrl(WEB);
  }

  private boolean allowed() { return checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED; }

  @Override public void onRequestPermissionsResult(int code, String[] p, int[] g) {
    super.onRequestPermissionsResult(code, p, g);
    if (geo != null) { geo.invoke(geoOrigin, allowed(), false); geo = null; }
  }

  private WebResourceResponse serve(Uri u) {
    String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/", "");
    try {
      if (path.startsWith("osmer/")) {
        String p = path.substring(6);
        if (!p.matches("|xml/(previsioni|stazioni)/[A-Za-z0-9]+\\.xml")) return error(404);
        HttpURLConnection c = (HttpURLConnection) new URL(OSMER + p).openConnection();
        c.setConnectTimeout(12000); c.setReadTimeout(12000);
        if (c.getResponseCode() != 200) { c.disconnect(); return error(502); }
        return new WebResourceResponse("text/plain", "utf-8", 200, "OK", Map.of("Access-Control-Allow-Origin", "*", "Cache-Control", "no-store"), c.getInputStream());
      }
      if (path.isEmpty()) path = "index.html";
      String type = TYPES.getOrDefault(path.substring(path.lastIndexOf('.') + 1), "application/octet-stream");
      return new WebResourceResponse(type, type.startsWith("image") || type.startsWith("font") ? null : "utf-8", getAssets().open(path));
    } catch (IOException e) { return error(path.startsWith("osmer/") ? 502 : 404); }
  }
  private static WebResourceResponse error(int code) { return new WebResourceResponse("text/plain", "utf-8", code, "Non disponibile", Map.of(), new ByteArrayInputStream(new byte[0])); }

  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
