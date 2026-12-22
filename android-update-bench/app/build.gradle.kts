// App de demonstracao da bancada:
//   flavor a -> versao A, formato antigo (v1), versionCode 1
//   flavor b -> versao B, formato novo (v2), versionCode 2
// O mesmo applicationId de teste e a mesma chave de teste sao usados nas duas.
// O ponto de teste (BenchControlReceiver) vive so em src/debug; nunca entra em release.
plugins {
    id("com.android.application")
}

val benchRoot = rootProject.projectDir
val syncBenchAssets by tasks.registering(Sync::class) {
    from(File(benchRoot, "bench-core")) {
        include("*.js")
        into("core")
    }
    from(File(benchRoot, "fixtures/seed-v1.json"))
    from(File(benchRoot, "fixtures/unknown-format-v99.json"))
    into(layout.buildDirectory.dir("generated/benchAssets").get().asFile)
}

android {
    namespace = "com.fluentia.bench"
    compileSdk = 35

    defaultConfig {
        // applicationId de teste. Pode ser trocado para gerar uma APK com outro
        // pacote e testar a rejeicao por pacote (nunca para producao).
        applicationId = System.getenv("BENCH_APPLICATION_ID") ?: "com.fluentia.world.bench"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0-bench"
    }

    flavorDimensions += "version"
    productFlavors {
        create("a") {
            dimension = "version"
            versionCode = (System.getenv("BENCH_VERSION_A") ?: "1").toInt()
            versionName = "1.0-bench-A"
            matchingFallbacks += listOf("a")
        }
        create("b") {
            dimension = "version"
            versionCode = (System.getenv("BENCH_VERSION_B") ?: "2").toInt()
            versionName = "2.0-bench-B"
            matchingFallbacks += listOf("b")
        }
    }

    signingConfigs {
        create("benchTest") {
            // Chave de teste. Gerar com tools/make-test-keystore.sh.
            // Nunca usar esta chave no Fluentia real.
            val keyFile = rootProject.file(System.getenv("BENCH_KEYSTORE") ?: "keys/bench-test.p12")
            if (keyFile.exists()) {
                storeFile = keyFile
            }
            storeType = "PKCS12"
            storePassword = System.getenv("BENCH_STORE_PASSWORD") ?: "fluentia-bench-test"
            keyAlias = System.getenv("BENCH_KEY_ALIAS") ?: "fluentia-bench-test"
            keyPassword = System.getenv("BENCH_KEY_PASSWORD") ?: "fluentia-bench-test"
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
            // As APKs de teste sao assinadas com a chave de teste.
            signingConfig = signingConfigs.getByName("benchTest")
        }
        release {
            isMinifyEnabled = false
            // Nao define signingConfig: um release de teste nao deve ser publicado.
            // O ponto de teste nao existe neste build type.
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets {
        getByName("main") {
            assets.srcDirs(
                "src/main/assets",
                layout.buildDirectory.dir("generated/benchAssets").get().asFile,
            )
        }
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}

tasks.named("preBuild") {
    dependsOn(syncBenchAssets)
}
