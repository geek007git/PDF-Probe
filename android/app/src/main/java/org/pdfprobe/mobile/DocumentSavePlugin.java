package org.pdfprobe.mobile;

import android.app.Activity;
import android.content.Intent;
import android.content.Context;
import android.print.PrintManager;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "DocumentSave")
public class DocumentSavePlugin extends Plugin {
    @PluginMethod
    public void print(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                String title = call.getString("title", "PDF Probe document");
                PrintManager manager = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                manager.print(title, getBridge().getWebView().createPrintDocumentAdapter(title), null);
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not open printing", error);
            }
        });
    }

    @PluginMethod
    public void save(PluginCall call) {
        try {
            source(call); // Restrict bridge reads to staged export files.
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(call.getString("mime", "application/octet-stream"));
            intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", "document"));
            startActivityForResult(call, intent, "documentCreated");
        } catch (Exception error) {
            call.reject("Could not open the save picker", error);
        }
    }

    private File source(PluginCall call) throws Exception {
        String path = call.getString("path");
        if (path == null) throw new IllegalArgumentException("Missing export path");
        File root = new File(getContext().getCacheDir(), "exports").getCanonicalFile();
        File file = new File(getContext().getCacheDir(), path).getCanonicalFile();
        if (!file.getPath().startsWith(root.getPath() + File.separator) || !file.isFile()) {
            throw new IllegalArgumentException("Invalid export path");
        }
        return file;
    }

    @ActivityCallback
    private void documentCreated(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Save cancelled", "CANCELLED");
            return;
        }
        // Copy on the bridge worker, keeping large PDFs off the UI thread.
        getBridge().execute(() -> {
            try (FileInputStream input = new FileInputStream(source(call));
                 OutputStream output = getContext().getContentResolver().openOutputStream(result.getData().getData(), "wt")) {
                if (output == null) throw new IllegalStateException("Destination unavailable");
                byte[] buffer = new byte[65536];
                int length;
                while ((length = input.read(buffer)) != -1) output.write(buffer, 0, length);
                output.flush();
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not save the document", error);
            }
        });
    }
}
