import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The companion's address on the tailnet, offered on the first start (docs/android.md): `jobpanic.url` in
// local.properties, which build.sh writes from `tailscale status`. Never in git: it names the user's machine.
val local = Properties().apply { rootProject.file("local.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) } }

android {
    namespace = "io.github.personalautomation.jobpanic"
    compileSdk = 35
    defaultConfig {
        applicationId = "io.github.personalautomation.jobpanic"
        minSdk = 28
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "COMPANION_URL", "\"${local.getProperty("jobpanic.url", "")}\"")
    }
    buildFeatures { buildConfig = true }
    signingConfigs {
        create("own") {
            // The user's own key (build.sh makes it once): an update must be signed by the same one.
            storeFile = file(local.getProperty("jobpanic.keystore", "missing.jks"))
            storePassword = local.getProperty("jobpanic.keystorePassword", "")
            keyAlias = "jobpanic"
            keyPassword = local.getProperty("jobpanic.keystorePassword", "")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("own")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.isReturnDefaultValues = true }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
