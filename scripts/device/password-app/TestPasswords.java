package com.maglev.testpasswords;

import android.app.assist.AssistStructure;
import android.os.CancellationSignal;
import android.service.autofill.AutofillService;
import android.service.autofill.Dataset;
import android.service.autofill.FillCallback;
import android.service.autofill.FillContext;
import android.service.autofill.FillRequest;
import android.service.autofill.FillResponse;
import android.service.autofill.SaveCallback;
import android.service.autofill.SaveInfo;
import android.service.autofill.SaveRequest;
import android.text.InputType;
import android.util.Log;
import android.util.Pair;
import android.view.View;
import android.view.ViewStructure;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillValue;
import android.widget.RemoteViews;
import java.util.List;
import java.util.TreeSet;

/**
 * A password app for emulators. It offers one made-up sign-in for every page and writes to the log what Android told it:
 * addresses and how many boxes, never what is in them. check-password-apps.js reads those lines.
 */
public class TestPasswords extends AutofillService {
    private static final String TAG = "TestPasswords";
    // Also in check-password-apps.js.
    private static final String NAME = "reader";
    private static final String PASSWORD = "paper-lantern-7";

    private static final class Found {
        AutofillId name;
        AutofillId password;
        int boxes;
        int passwords;
        int filled;
        final TreeSet<String> sites = new TreeSet<>();
    }

    @Override
    public void onFillRequest(FillRequest request, CancellationSignal signal, FillCallback callback) {
        Found found = read(request.getFillContexts());
        log("fill", found);
        if (found.password == null) {
            callback.onSuccess(null);
            return;
        }
        RemoteViews row = new RemoteViews(getPackageName(), android.R.layout.simple_list_item_1);
        row.setTextViewText(android.R.id.text1, "Test sign-in");
        Dataset.Builder signIn = new Dataset.Builder(row).setValue(found.password, AutofillValue.forText(PASSWORD));
        if (found.name != null) signIn.setValue(found.name, AutofillValue.forText(NAME));
        SaveInfo.Builder save = new SaveInfo.Builder(SaveInfo.SAVE_DATA_TYPE_PASSWORD, new AutofillId[] {found.password});
        if (found.name != null) save.setOptionalIds(new AutofillId[] {found.name});
        callback.onSuccess(new FillResponse.Builder().addDataset(signIn.build()).setSaveInfo(save.build()).build());
    }

    @Override
    public void onSaveRequest(SaveRequest request, SaveCallback callback) {
        log("save", read(request.getFillContexts()));
        callback.onSuccess();
    }

    private static void log(String what, Found f) {
        Log.i(TAG, what + " sites=" + f.sites + " boxes=" + f.boxes + " passwords=" + f.passwords + " filled=" + f.filled);
    }

    private static Found read(List<FillContext> contexts) {
        Found found = new Found();
        AssistStructure screen = contexts.get(contexts.size() - 1).getStructure();
        for (int i = 0; i < screen.getWindowNodeCount(); i++) read(screen.getWindowNodeAt(i).getRootViewNode(), found);
        return found;
    }

    private static void read(AssistStructure.ViewNode node, Found found) {
        if (node.getWebDomain() != null) found.sites.add(node.getWebDomain());
        if (node.getAutofillType() == View.AUTOFILL_TYPE_TEXT) {
            found.boxes++;
            AutofillValue value = node.getAutofillValue();
            if (value != null && value.isText() && value.getTextValue().length() > 0) found.filled++;
            if (isPassword(node)) {
                found.passwords++;
                if (found.password == null) found.password = node.getAutofillId();
            } else if (hint(node, "username") || "text".equals(htmlType(node))) {
                if (found.name == null) found.name = node.getAutofillId();
            }
        }
        for (int i = 0; i < node.getChildCount(); i++) read(node.getChildAt(i), found);
    }

    private static boolean isPassword(AssistStructure.ViewNode node) {
        if (hint(node, "password") || "password".equals(htmlType(node))) return true;
        int input = node.getInputType();
        int variation = input & InputType.TYPE_MASK_VARIATION;
        return (input & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_TEXT
            && (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD);
    }

    private static boolean hint(AssistStructure.ViewNode node, String wanted) {
        String[] hints = node.getAutofillHints();
        if (hints != null) for (String hint : hints) if (hint != null && hint.toLowerCase().contains(wanted)) return true;
        return false;
    }

    private static String htmlType(AssistStructure.ViewNode node) {
        ViewStructure.HtmlInfo html = node.getHtmlInfo();
        if (html == null || html.getAttributes() == null) return null;
        for (Pair<String, String> attribute : html.getAttributes()) if ("type".equals(attribute.first)) return attribute.second;
        return null;
    }
}
