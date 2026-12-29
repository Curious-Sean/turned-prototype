<?php
// Ticket 663: Nimmt eine Fehlermeldung aus Turned an und schickt sie als E-Mail an info@turned.ch. Es speichert die Meldung
// nicht, nur wie viele heute ankamen. Läuft ab PHP 7.4. Der Absender ist unbekannt: Der Text ist eine fremde Eingabe.
declare(strict_types=1);

const EMPFAENGER = 'info@turned.ch';
const HOECHSTENS_BYTES = 40000;
const HOECHSTENS_AM_TAG = 100;

function ende(int $status): void
{
    http_response_code($status);
    header('Cache-Control: no-store');
    exit;
}

/** Zählt diese Meldung mit. Falsch, wenn die Grenze des Tages erreicht ist. */
function nochPlatz(): bool
{
    $datei = @fopen(sys_get_temp_dir() . '/turned-meldungen.txt', 'c+');
    if ($datei === false || !flock($datei, LOCK_EX)) {
        ende(503);
    }
    [$tag, $anzahl] = explode(' ', (string) stream_get_contents($datei)) + ['', '0'];
    $anzahl = $tag === date('Y-m-d') ? (int) $anzahl : 0;
    $platz = $anzahl < HOECHSTENS_AM_TAG;
    if ($platz) {
        ftruncate($datei, 0);
        rewind($datei);
        fwrite($datei, date('Y-m-d') . ' ' . ($anzahl + 1));
    }
    fclose($datei);
    return $platz;
}

/** Nur Zeichen, die im Betreff nichts auslösen, vor allem keine Zeilenumbrüche. */
function fuerBetreff($wert): string
{
    return is_string($wert) ? substr((string) preg_replace('/[^A-Za-z0-9._ -]/', '', $wert), 0, 60) : '';
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    ende(405);
}
// Eine fremde Webseite kann diesen Typ ohne Erlaubnis nicht senden, und die Erlaubnis gibt das Skript nie.
if (strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
    ende(415);
}
$roh = (string) file_get_contents('php://input', false, null, 0, HOECHSTENS_BYTES + 1);
if (strlen($roh) > HOECHSTENS_BYTES) {
    ende(413);
}
$meldung = json_decode($roh, true);
$text = is_array($meldung) ? ($meldung['text'] ?? null) : null;
if (!is_string($text) || trim($text) === '') {
    ende(400);
}
if (!nochPlatz()) {
    ende(429);
}
$betreff = trim('Turned-Meldung ' . fuerBetreff($meldung['fassung'] ?? '') . ' ' . fuerBetreff($meldung['code'] ?? ''));
$kopf = [
    'From' => EMPFAENGER,
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=UTF-8',
    'Content-Transfer-Encoding' => 'base64',
];
ende(mail(EMPFAENGER, $betreff, chunk_split(base64_encode($text)), $kopf) ? 204 : 500);
