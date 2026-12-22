package com.fluentia.bench;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

// PONTO DE TESTE: so existe no build type debug (APKs de teste).
// Nunca e incluido em release/producao.
//
// Accoes (enviadas por adb shell am broadcast):
//   BENCH_SEED       --es fixture seed-v1 | unknown-format-v99
//   BENCH_DUMP       escreve files/bench-dump.json (estado, hash, versao)
//   BENCH_FAULT      --es mode none | before-write | after-write
//   BENCH_CLEAR_FAULT
//   BENCH_INFO
// O script le o dump com: adb exec-out run-as <pkg> cat files/bench-dump.json
public class BenchControlReceiver extends BroadcastReceiver {
    static final String PREFIX = "com.fluentia.world.bench.action.";
    static final String ACTION_SEED = PREFIX + "BENCH_SEED";
    static final String ACTION_DUMP = PREFIX + "BENCH_DUMP";
    static final String ACTION_FAULT = PREFIX + "BENCH_FAULT";
    static final String ACTION_CLEAR_FAULT = PREFIX + "BENCH_CLEAR_FAULT";
    static final String ACTION_INFO = PREFIX + "BENCH_INFO";

    private static final String STATE_FILE = "fluentia-bench-state.json";
    private static final String DUMP_FILE = "bench-dump.json";
    private static final String FAULT_FILE = "bench-fault.txt";

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (action == null) return;
        try {
            if (ACTION_SEED.equals(action)) {
                seed(context, intent.getStringExtra("fixture"));
            } else if (ACTION_DUMP.equals(action)) {
                dump(context);
            } else if (ACTION_FAULT.equals(action)) {
                setFault(context, intent.getStringExtra("mode"));
            } else if (ACTION_CLEAR_FAULT.equals(action)) {
                clearFault(context);
            } else if (ACTION_INFO.equals(action)) {
                dump(context);
            }
        } catch (Exception error) {
            try {
                JSONObject failed = new JSONObject();
                failed.put("error", error.getClass().getSimpleName() + ": " + error.getMessage());
                failed.put("readAt", System.currentTimeMillis());
                BenchStore.writeAtomic(new File(context.getFilesDir(), DUMP_FILE), failed.toString());
            } catch (Exception ignored) {
                // Nada mais a fazer num receiver de teste.
            }
        }
    }

    private void seed(Context context, String fixture) throws IOException {
        String assetName = "unknown-format-v99".equals(fixture) ? "unknown-format-v99.json" : "seed-v1.json";
        String text = readAsset(context, assetName);
        BenchStore.writeAtomic(new File(context.getFilesDir(), STATE_FILE), text);
    }

    private void setFault(Context context, String mode) throws IOException {
        File faultFile = new File(context.getFilesDir(), FAULT_FILE);
        String normalized = mode == null ? "none" : mode;
        if ("none".equals(normalized)) {
            //noinspection ResultOfMethodCallIgnored
            faultFile.delete();
            return;
        }
        if (!"before-write".equals(normalized) && !"after-write".equals(normalized)) {
            throw new IllegalArgumentException("modo de falha invalido: " + normalized);
        }
        BenchStore.writeAtomic(faultFile, normalized);
    }

    private void clearFault(Context context) {
        File faultFile = new File(context.getFilesDir(), FAULT_FILE);
        //noinspection ResultOfMethodCallIgnored
        faultFile.delete();
    }

    private void dump(Context context) throws Exception {
        File stateFile = new File(context.getFilesDir(), STATE_FILE);
        File faultFile = new File(context.getFilesDir(), FAULT_FILE);
        JSONObject dump = new JSONObject();

        PackageInfo packageInfo = context.getPackageManager()
                .getPackageInfo(context.getPackageName(), 0);
        long versionCode;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            versionCode = packageInfo.getLongVersionCode();
        } else {
            versionCode = packageInfo.versionCode;
        }
        dump.put("packageName", context.getPackageName());
        dump.put("versionCode", versionCode);
        dump.put("versionName", packageInfo.versionName == null ? "" : packageInfo.versionName);
        dump.put("readAt", System.currentTimeMillis());

        boolean exists = stateFile.exists();
        dump.put("fileExists", exists);
        if (exists) {
            String raw = BenchStore.readText(stateFile);
            dump.put("raw", raw);
            dump.put("rawHash", sha256(raw));
            try {
                JSONObject parsed = new JSONObject(raw);
                if (parsed.has("schemaVersion")) {
                    dump.put("schemaVersion", parsed.get("schemaVersion"));
                } else {
                    dump.put("schemaVersion", JSONObject.NULL);
                }
                JSONObject migration = parsed.optJSONObject("migration");
                if (migration != null && migration.has("count")) {
                    dump.put("migrationCount", migration.get("count"));
                } else {
                    dump.put("migrationCount", JSONObject.NULL);
                }
            } catch (Exception parseError) {
                dump.put("schemaVersion", JSONObject.NULL);
                dump.put("migrationCount", JSONObject.NULL);
                dump.put("parseError", parseError.getClass().getSimpleName());
            }
        } else {
            dump.put("raw", JSONObject.NULL);
            dump.put("rawHash", JSONObject.NULL);
            dump.put("schemaVersion", JSONObject.NULL);
            dump.put("migrationCount", JSONObject.NULL);
        }
        dump.put("fault", faultFile.exists() ? BenchStore.readText(faultFile).trim() : "none");
        BenchStore.writeAtomic(new File(context.getFilesDir(), DUMP_FILE), dump.toString());
    }

    private static String readAsset(Context context, String name) throws IOException {
        try (InputStream input = context.getAssets().open(name)) {
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            byte[] chunk = new byte[4096];
            int read;
            while ((read = input.read(chunk)) != -1) {
                buffer.write(chunk, 0, read);
            }
            return buffer.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static String sha256(String text) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(text.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(hash.length * 2);
        for (byte value : hash) {
            hex.append(String.format("%02x", value & 0xff));
        }
        return hex.toString();
    }
}
