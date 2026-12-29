package com.acme.shop;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** A shop with two screens: the cart, and the checkout. */
public class Shop extends Activity {
  static final int INK = 0xFF17171A, SOFT = 0xFF6B6B72, BLUE = 0xFF1C5CFF;
  boolean paying;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().setStatusBarColor(Color.WHITE);
    getWindow().setNavigationBarColor(Color.WHITE);
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    cart();
  }

  @Override public void onBackPressed() {
    if (paying) cart(); else super.onBackPressed();
  }

  void cart() {
    paying = false;
    LinearLayout page = page("Your cart", "3 items");
    page.addView(card(0xFFFF8A6B, "Trail shoes", "Size 42", "$89"));
    page.addView(card(0xFF5C9DFF, "Rain jacket", "Blue, M", "$120"));
    page.addView(card(0xFF5CC98C, "Water bottle", "750 ml", "$18"));
    finish(page, button(R.id.checkout, "Check out", BLUE, Color.WHITE, v -> checkout()));
  }

  void checkout() {
    paying = true;
    LinearLayout page = page("Checkout", "Step 2 of 2");
    page.addView(card(0, "Ana Pérez", "Av. Santa Fe 1234, Buenos Aires", ""));
    page.addView(card(0, "Standard delivery", "Arrives on Friday", "Free"));
    finish(page, button(R.id.pay, "Pay $227", 0xFFE9EDF8, 0xFFC3CCE2, v -> {}));
  }

  LinearLayout page(String title, String under) {
    LinearLayout page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setBackgroundColor(Color.WHITE);
    page.setFitsSystemWindows(true);
    page.setPadding(dp(20), dp(56), dp(20), dp(44));
    page.addView(text(title, 28, INK, true));
    TextView small = text(under, 15, SOFT, false);
    small.setPadding(0, dp(2), 0, dp(18));
    page.addView(small);
    return page;
  }

  void finish(LinearLayout page, View button) {
    LinearLayout row = row();
    row.setPadding(0, dp(10), 0, 0);
    row.addView(text("Total", 19, INK, true), new LinearLayout.LayoutParams(0, -2, 1));
    TextView total = text("$227", 19, INK, true);
    total.setId(R.id.total);
    row.addView(total);
    page.addView(row);
    page.addView(new View(this), new LinearLayout.LayoutParams(-1, 0, 1));
    page.addView(button, new LinearLayout.LayoutParams(-1, dp(56)));
    setContentView(page);
  }

  View card(int color, String name, String about, String price) {
    LinearLayout row = row();
    row.setPadding(dp(14), dp(14), dp(14), dp(14));
    GradientDrawable edge = shape(Color.WHITE, 16);
    edge.setStroke(dp(1), 0xFFE6E6EA);
    row.setBackground(edge);
    if (color != 0) {
      View picture = new View(this);
      picture.setBackground(shape(color, 12));
      LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(dp(60), dp(60));
      at.rightMargin = dp(14);
      row.addView(picture, at);
    }
    LinearLayout words = new LinearLayout(this);
    words.setOrientation(LinearLayout.VERTICAL);
    words.addView(text(name, 16, INK, true));
    words.addView(text(about, 14, SOFT, false));
    row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
    row.addView(text(price, 16, INK, true));
    LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(-1, -2);
    at.bottomMargin = dp(12);
    row.setLayoutParams(at);
    return row;
  }

  LinearLayout row() {
    LinearLayout row = new LinearLayout(this);
    row.setGravity(Gravity.CENTER_VERTICAL);
    return row;
  }

  Button button(int id, String words, int ground, int ink, View.OnClickListener press) {
    Button button = new Button(this);
    button.setId(id);
    button.setText(words);
    button.setTextSize(16);
    button.setAllCaps(false);
    button.setTypeface(Typeface.DEFAULT_BOLD);
    button.setTextColor(ink);
    button.setBackground(shape(ground, 14));
    button.setStateListAnimator(null);
    button.setOnClickListener(press);
    return button;
  }

  TextView text(String words, int size, int color, boolean bold) {
    TextView text = new TextView(this);
    text.setText(words);
    text.setTextSize(size);
    text.setTextColor(color);
    if (bold) text.setTypeface(Typeface.DEFAULT_BOLD);
    return text;
  }

  GradientDrawable shape(int color, int round) {
    GradientDrawable shape = new GradientDrawable();
    shape.setColor(color);
    shape.setCornerRadius(dp(round));
    return shape;
  }

  int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }
}
