<?php
// Ticket 680: Nennt der Landingpage die neuste Version, die auf GitHub veröffentlicht ist. Der Server fragt, nicht der
// Browser: So erfährt GitHub nichts über die Besucher. Die Antwort gilt 15 Minuten, auch nach einer gescheiterten Anfrage,
// damit bei einem Ausfall nicht jeder Besucher wartet. Läuft ab PHP 7.4.
declare(strict_types=1);

const QUELLE = 'https://api.github.com/repos/Curious-Sean/turned-prototype/releases/latest';
const GILT_SEKUNDEN = 900;
const WARTET_SEKUNDEN = 3;
const FORM = '/^\d{1,4}\.\d{1,4}\.\d{1,4}$/D';

function holen(): string
{
    $kopf = ['Accept: application/vnd.github+json', 'User-Agent: Landingpage'];
    if (function_exists('curl_init')) {
        $anfrage = curl_init(QUELLE);
        curl_setopt_array($anfrage, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FAILONERROR => true, CURLOPT_HTTPHEADER => $kopf, CURLOPT_TIMEOUT => WARTET_SEKUNDEN]);
        return (string) curl_exec($anfrage);
    }
    return (string) @file_get_contents(QUELLE, false, stream_context_create(['http' => ['header' => $kopf, 'timeout' => WARTET_SEKUNDEN]]));
}

/** Die Version aus der Antwort von GitHub. Leer, solange eine Programmdatei fehlt. Linux gibt es ab 0.9.0. */
function versionAus(string $antwort): string
{
    $release = json_decode($antwort, true);
    $marke = is_array($release) ? ($release['tag_name'] ?? '') : '';
    $version = is_string($marke) && strpos($marke, 'v') === 0 ? substr($marke, 1) : '';
    if (!preg_match(FORM, $version)) {
        return '';
    }
    $da = [];
    foreach ($release['assets'] ?? [] as $datei) {
        if (($datei['state'] ?? '') === 'uploaded') {
            $da[] = $datei['name'] ?? '';
        }
    }
    $noetig = ["Turned-Setup-$version.exe", "Turned-$version-Mac-Apple-Chip.zip", "Turned-$version-Mac-Intel.zip"];
    if (version_compare($version, '0.9.0', '>=')) {
        $noetig[] = "Turned-$version-Linux.deb";
    }
    return array_diff($noetig, $da) ? '' : $version;
}

$merkzettel = sys_get_temp_dir() . '/turned-neuste-version.txt';
$version = trim((string) @file_get_contents($merkzettel));
if (time() - (int) @filemtime($merkzettel) >= GILT_SEKUNDEN) {
    // Zuerst die Zeit setzen: Wer während der Anfrage kommt, bekommt die bekannte Version und fragt nicht auch noch.
    @touch($merkzettel);
    $neu = versionAus(holen());
    if ($neu !== '') {
        $version = $neu;
        @file_put_contents($merkzettel, $version, LOCK_EX);
    }
}
header('Content-Type: text/javascript; charset=UTF-8');
header('Cache-Control: no-store');
echo 'window.NEUSTE_VERSION = ' . json_encode(preg_match(FORM, $version) ? $version : '') . ';';
