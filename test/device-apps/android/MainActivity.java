// SPDX-License-Identifier: MIT
package io.scrcpyplus.verify.android;
import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.*;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
public final class MainActivity extends Activity {
  private LinearLayout page;
  private int taps, sites, beat;
  private final int[] seen = new int[11];
  private TextView heart, flags, trace, scroll;
  private Button test, pages;
  private boolean active;
  private final ArrayList<WebView> tabs = new ArrayList<>();
  private int dp(int n) {
    return (int) (n * getResources().getDisplayMetrics().density + .5f);
  }
  private TextView row(String name, int size) {
    TextView label = new TextView(this);
    label.setText(name);
    label.setTextSize(size);
    label.setTextColor(0xff14334e);
    label.setPadding(0, dp(2), 0, dp(2));
    label.setGravity(Gravity.CENTER);
    page.addView(label);
    return label;
  }
  private LinearLayout group() {
    LinearLayout row = new LinearLayout(this);
    row.setOrientation(LinearLayout.HORIZONTAL);
    row.setGravity(Gravity.CENTER);
    page.addView(row, new LinearLayout.LayoutParams(-1, dp(50)));
    return row;
  }
  private Button button(LinearLayout row, String name, Runnable r) {
    Button b = new Button(this);
    b.setText(name);
    b.setAllCaps(false);
    b.setOnClickListener(v -> r.run());
    row.addView(b, new LinearLayout.LayoutParams(dp(105), dp(46)));
    return b;
  }
  private File data() {
    return new File(getFilesDir(), "spcheck.data");
  }
  private File cache() {
    return new File(getCacheDir(), "spcheck.cache");
  }
  private void put(File file) throws Exception {
    try (FileOutputStream f = new FileOutputStream(file)) {
      f.write("SP-A-726".getBytes(StandardCharsets.UTF_8));
      f.getFD().sync();
    }
  }
  private void mark() {
    try {
      put(data());
      put(cache());
      if (!getSharedPreferences("spcheck", 0).edit().putString("probe", "SP-A-726").commit())
        throw new Exception();
      read();
    } catch (Exception e) {
      flags.setText("WRITE ERROR");
    }
  }
  private int present(File file) {
    if (!file.exists())
      return 0;
    try (java.io.FileInputStream stream = new java.io.FileInputStream(file)) {
      byte[] buffer = new byte[9];
      return stream.read(buffer) == 8
              && new String(buffer, 0, 8, StandardCharsets.UTF_8).equals("SP-A-726")
          ? 1
          : -1;
    } catch (java.io.IOException e) {
      return -1;
    }
  }
  private void read() {
    flags.setText("F" + present(data()) + " C" + present(cache()) + " P"
        + ("SP-A-726".equals(getSharedPreferences("spcheck", 0).getString("probe", "")) ? 1 : 0));
  }
  private void clearPages() {
    for (WebView w : tabs) {
      page.removeView(w);
      w.stopLoading();
      w.destroy();
    }
    tabs.clear();
  }
  private void next() {
    sites = (sites + 1) % 3;
    if (sites == 0) {
      clearPages();
    } else {
      WebView w = new WebView(this);
      w.getSettings().setBlockNetworkLoads(true);
      w.getSettings().setAllowFileAccess(false);
      w.getSettings().setAllowContentAccess(false);
      w.getSettings().setJavaScriptEnabled(false);
      try (InputStream input = getAssets().open(sites == 1 ? "one.html" : "two.html")) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] chunk = new byte[2048];
        int count;
        while ((count = input.read(chunk)) != -1) bytes.write(chunk, 0, count);
        w.loadDataWithBaseURL("about:blank", bytes.toString("UTF-8"), "text/html", "UTF-8", null);
      } catch (java.io.IOException error) {
        w.destroy();
        pages.setText("LOAD ERROR");
        return;
      }
      page.addView(w, new LinearLayout.LayoutParams(-1, 0, 1f));
      tabs.add(w);
    }
    pages.setText("Tabs " + sites);
  }
  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setGravity(Gravity.CENTER_HORIZONTAL);
    page.setBackgroundColor(0xffeef7fa);
    page.setPadding(dp(4), dp(36), dp(4), dp(26));
    row("SPProof Android", 18);
    flags = row("", 17);
    read();
    LinearLayout g = group();
    button(g, "Mark", this::mark);
    button(g, "Read", this::read);
    test = button(g, "Tap 0", () -> test.setText("Tap " + (++taps)));
    LinearLayout h = group();
    button(h, "Wide", () -> setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE));
    button(h, "Tall", () -> setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
    pages = button(h, "Tabs 0", this::next);
    trace = row("Trace 0", 12);
    scroll = row("Scroll 0", 12);
    heart = row("PULSE 0", 14);
    // Keep the system keyboard out of the test. A tap must focus the field first.
    page.setFocusableInTouchMode(true);
    EditText field = new EditText(this);
    field.setSingleLine(true);
    field.setHint("Type here");
    field.setContentDescription("Test input");
    field.setShowSoftInputOnFocus(false);
    field.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
    page.addView(field, new LinearLayout.LayoutParams(-1, dp(48)));
    WebView.setWebContentsDebuggingEnabled(true);
    android.view.View stripe = new android.view.View(this) {
      protected void onDraw(android.graphics.Canvas c) {
        c.drawColor(
            (android.os.SystemClock.elapsedRealtime() / 400) % 2 == 0 ? 0xffef8050 : 0xff8560ff);
        postInvalidateDelayed(420);
      }
    };
    page.addView(stripe, new LinearLayout.LayoutParams(-1, dp(4)));
    setContentView(page);
  }
  private final Runnable ticker = new Runnable() {
    public void run() {
      if (active) {
        beat = (beat + 1) % 1000;
        heart.setText("PULSE " + beat);
        heart.setBackgroundColor(beat % 2 == 0 ? 0xffaae5dd : 0xffa9d6fa);
        heart.postDelayed(this, 3200);
      }
    }
  };
  @Override
  protected void onResume() {
    super.onResume();
    active = true;
    heart.removeCallbacks(ticker);
    ticker.run();
  }
  @Override
  protected void onPause() {
    active = false;
    heart.removeCallbacks(ticker);
    super.onPause();
  }
  @Override
  protected void onDestroy() {
    clearPages();
    super.onDestroy();
  }
  @Override
  public boolean dispatchKeyEvent(KeyEvent e) {
    if (trace != null) {
      final int[] codes = {KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_TAB, KeyEvent.KEYCODE_DEL,
          KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN,
          KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT,
          KeyEvent.KEYCODE_DPAD_RIGHT};
      for (int j = 0; j < codes.length; j++)
        if (e.getKeyCode() == codes[j]) {
          if (e.getAction() == KeyEvent.ACTION_DOWN) {
            seen[j]++;
            String s = "Trace";
            for (int k = 0; k < 10; k++) s += " " + seen[k];
            trace.setText(s);
          }
          return true;
        }
    }
    return super.dispatchKeyEvent(e);
  }
  @Override
  public boolean dispatchGenericMotionEvent(MotionEvent e) {
    if (scroll != null && e.getActionMasked() == MotionEvent.ACTION_SCROLL) {
      scroll.setText("Scroll " + (++seen[10]));
      return true;
    }
    return super.dispatchGenericMotionEvent(e);
  }
}
