#!/usr/bin/env bash
# Compila las APK de laboratorio.ia sin Gradle (aapt2 nativo + javac + d8 + apksigner), para equipos
# donde Gradle no funciona (p. ej. Termux/PRoot en arm64: Gradle baja un aapt2 x86).
#
#   android/construir.sh            → las dos ediciones
#   android/construir.sh personal   → solo la que abre la nube
#
# Ediciones (igual que los productFlavors de app/build.gradle):
#   personal → abre directamente la nube (servidor de android/personal.properties o la de producción)
#   publica  → busca el servidor en este teléfono (Termux, 127.0.0.1:8790)
#
# Firma: android/firma/lab-ia.jks (no se versiona). La contraseña se lee de LAB_IA_APK_CLAVE o de
# android/firma/clave.txt. Si no existe la llave se crea una nueva: NO la regeneres después, o quien
# tenga la app instalada tendrá que desinstalarla para actualizar.
#
# Usa el d8 de build-tools 35: el de 34 se cae («String.length() … is null») con las clases internas
# compiladas con javac 21.
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_SDK:-/usr/lib/android-sdk}
JAR=$SDK/platforms/android-34/android.jar
AAPT2=$SDK/build-tools/debian/aapt2
BT=$SDK/build-tools/35.0.0
APP=app/src/main
VN=$(grep -oP "versionName '\K[^']+" app/build.gradle)
VC=$(grep -oP 'versionCode \K\d+' app/build.gradle)
NUBE_PRODUCCION=https://lab-ia.reserchlab.workers.dev
EDICIONES=${1:-"personal publica"}

KS=firma/lab-ia.jks
CLAVE=${LAB_IA_APK_CLAVE:-$( [ -f firma/clave.txt ] && cat firma/clave.txt || true )}
if [ ! -f "$KS" ]; then
  mkdir -p firma && chmod 700 firma
  CLAVE=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')
  keytool -genkeypair -keystore "$KS" -alias lab-ia -keyalg RSA -keysize 3072 -validity 12000 \
    -storepass "$CLAVE" -keypass "$CLAVE" -dname "CN=laboratorio.ia, O=ResearchLab AI" >/dev/null 2>&1
  echo "$CLAVE" > firma/clave.txt && chmod 600 firma/clave.txt "$KS"
  echo "» llave nueva creada en android/$KS (guárdala: sin ella no se puede actualizar la app)"
fi
[ -n "$CLAVE" ] || { echo "Falta la contraseña de la llave (LAB_IA_APK_CLAVE o firma/clave.txt)"; exit 1; }

mkdir -p salida
for ED in $EDICIONES; do
  case "$ED" in
    personal) SERVIDOR=$(grep -oP '^servidor=\K.+' personal.properties 2>/dev/null || echo "$NUBE_PRODUCCION") ;;
    publica)  SERVIDOR=http://127.0.0.1:8790 ;;
    *) echo "Edición desconocida: $ED"; exit 1 ;;
  esac
  OUT=build-sin-gradle/$ED
  rm -rf "$OUT" && mkdir -p "$OUT"/{flat,gen/com/cardon/lab,classes,dex}
  echo "» $ED ($VN, versionCode $VC) → $SERVIDOR"

  # Manifiesto con el paquete (Gradle lo pone desde el namespace).
  sed 's#<manifest xmlns:android="http://schemas.android.com/apk/res/android">#<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.cardon.lab">#' \
    "$APP/AndroidManifest.xml" > "$OUT/AndroidManifest.xml"

  "$AAPT2" compile --dir "$APP/res" -o "$OUT/flat/"
  "$AAPT2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$OUT/AndroidManifest.xml" \
    -A "$APP/assets" --java "$OUT/gen" --min-sdk-version 24 --target-sdk-version 34 \
    --version-code "$VC" --version-name "$VN" "$OUT"/flat/*.flat -0 woff2

  cat > "$OUT/gen/com/cardon/lab/BuildConfig.java" <<EOF
package com.cardon.lab;
public final class BuildConfig {
  public static final boolean DEBUG = false;
  public static final String APPLICATION_ID = "com.cardon.lab";
  public static final String BUILD_TYPE = "release";
  public static final String FLAVOR = "$ED";
  public static final int VERSION_CODE = $VC;
  public static final String VERSION_NAME = "$VN";
  public static final String SERVIDOR_INICIAL = "$SERVIDOR";
}
EOF
  javac -nowarn --release 17 -cp "$JAR" -d "$OUT/classes" \
    $(find "$APP/java" "$OUT/gen" -name '*.java') 2>&1 | grep -v 'warning: \[options\]' || true
  [ -f "$OUT/classes/com/cardon/lab/MainActivity.class" ] || { echo "javac falló"; exit 1; }

  java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$JAR" \
    --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
  cp "$OUT/base.apk" "$OUT/sin-firmar.apk"
  python3 -I -c "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED); z.write(sys.argv[2],'classes.dex'); z.close()" "$OUT/sin-firmar.apk" "$OUT/dex/classes.dex"

  "$SDK/build-tools/debian/zipalign" -f -p 4 "$OUT/sin-firmar.apk" "$OUT/alineada.apk" 2>/dev/null || zipalign -f -p 4 "$OUT/sin-firmar.apk" "$OUT/alineada.apk"
  NOMBRE=laboratorio.ia$([ "$ED" = personal ] || echo "-$ED")-$VN.apk
  java -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-key-alias lab-ia --ks-pass "pass:$CLAVE" --key-pass "pass:$CLAVE" \
    --out "salida/$NOMBRE" "$OUT/alineada.apk"
  java -jar "$BT/lib/apksigner.jar" verify "salida/$NOMBRE"
  ls -la "salida/$NOMBRE"
done

# La edición de nube es la que se descarga desde la web (/descargar) y desde la landing (espejo).
if [ -f "salida/laboratorio.ia-$VN.apk" ]; then
  mkdir -p ../web/descargas
  cp "salida/laboratorio.ia-$VN.apk" ../web/descargas/laboratorio.ia.apk
  cp "salida/laboratorio.ia-$VN.apk" ../landing/laboratorio.ia.apk
  KB=$(( ($(stat -c %s "salida/laboratorio.ia-$VN.apk") + 1023) / 1024 ))
  sed -i -E "s/var APK = \{ version: \"[^\"]+\", tamanoKB: [0-9]+,/var APK = { version: \"$VN\", tamanoKB: $KB,/" ../nube/src/index.js
  echo "» copiada a web/descargas/ y landing/; nube/src/index.js anuncia la $VN ($KB KB)"
fi
