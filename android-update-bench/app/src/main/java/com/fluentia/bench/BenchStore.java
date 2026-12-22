package com.fluentia.bench;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.JavascriptInterface;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

// Camada de dados da demonstracao. O estado fica num unico ficheiro JSON na pasta
// privada da app. A escrita e atomica (ficheiro temporario + rename).
// O modo de falha de teste (bench-fault.txt) so e criado pelo receiver de debug.
public class BenchStore {
    static final String STATE_FILE = "fluentia-bench-state.json";
    static final String FAULT_FILE = "bench-fault.txt";

    private final Context context;
    private final File stateFile;
    private final File faultFile;

    public BenchStore(Context context) {
        this.context = context.getApplicationContext();
        this.stateFile = new File(this.context.getFilesDir(), STATE_FILE);
        this.faultFile = new File(this.context.getFilesDir(), FAULT_FILE);
    }

    @JavascriptInterface
    public String readState() {
        if (!stateFile.exists()) {
            return null;
        }
        try {
            return readText(stateFile);
        } catch (IOException error) {
            return null;
        }
    }

    @JavascriptInterface
    public void writeState(String json) {
        if (json == null) {
            throw new IllegalArgumentException("json nulo");
        }
        String fault = readFault();
        if ("before-write".equals(fault)) {
            // Interrupcao simulada antes de guardar: o ficheiro antigo fica intacto.
            throw new IllegalStateException("BENCH_FAULT_BEFORE_WRITE");
        }
        try {
            writeAtomic(stateFile, json);
        } catch (IOException error) {
            throw new IllegalStateException("BENCH_WRITE_FAILED: " + error.getMessage());
        }
        if ("after-write".equals(fault)) {
            // Interrupcao simulada depois de guardar: o processo morre sem confirmar.
            android.os.Process.killProcess(android.os.Process.myPid());
        }
    }

    @JavascriptInterface
    public String getAppInfo() {
        JSONObject info = new JSONObject();
        try {
            PackageInfo packageInfo = context.getPackageManager()
                    .getPackageInfo(context.getPackageName(), 0);
            info.put("packageName", context.getPackageName());
            long versionCode;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                versionCode = packageInfo.getLongVersionCode();
            } else {
                versionCode = packageInfo.versionCode;
            }
            info.put("versionCode", versionCode);
            info.put("versionName", packageInfo.versionName == null ? "" : packageInfo.versionName);
            info.put("stateFile", STATE_FILE);
        } catch (PackageManager.NameNotFoundException | JSONException error) {
            // Devolve o que tiver; a interface mostra o erro.
        }
        return info.toString();
    }

    private String readFault() {
        if (!faultFile.exists()) {
            return "none";
        }
        try {
            return readText(faultFile).trim();
        } catch (IOException error) {
            return "none";
        }
    }

    static String readText(File file) throws IOException {
        try (FileInputStream input = new FileInputStream(file)) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            int read;
            while ((read = input.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
            return buffer.toString(StandardCharsets.UTF_8.name());
        }
    }

    // Escreve num temporario, forca o disco e renomeia. Nunca apaga o original
    // antes de o novo estar completo.
    static void writeAtomic(File target, String text) throws IOException {
        File directory = target.getParentFile();
        if (directory != null && !directory.exists()) {
            //noinspection ResultOfMethodCallIgnored
            directory.mkdirs();
        }
        File temp = new File(directory, target.getName() + ".tmp");
        try (FileOutputStream output = new FileOutputStream(temp)) {
            output.write(text.getBytes(StandardCharsets.UTF_8));
            output.flush();
            output.getFD().sync();
        }
        if (!temp.renameTo(target)) {
            // Fallback raro (alguns sistemas de ficheiros nao substituem por rename).
            if (target.exists() && !target.delete()) {
                //noinspection ResultOfMethodCallIgnored
                temp.delete();
                throw new IOException("nao foi possivel substituir o ficheiro de estado");
            }
            if (!temp.renameTo(target)) {
                //noinspection ResultOfMethodCallIgnored
                temp.delete();
                throw new IOException("rename atomico falhou");
            }
        }
    }
}
