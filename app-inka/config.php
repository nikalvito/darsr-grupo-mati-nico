<?php
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('display_startup_errors', '0');
ini_set('log_errors', '1');

function loadEnvConfig(): void
{
    static $loaded = false;
    if ($loaded) {
        return;
    }
    $loaded = true;

    $candidatePaths = [
        '/etc/inka/inka.env',
        __DIR__ . '/.env',
    ];

    foreach ($candidatePaths as $path) {
        if (is_readable($path)) {
            $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            if ($lines !== false) {
                foreach ($lines as $line) {
                    $trimmed = trim($line);
                    if ($trimmed === '' || str_starts_with($trimmed, '#') || !str_contains($trimmed, '=')) {
                        continue;
                    }
                    [$key, $val] = explode('=', $trimmed, 2);
                    $key = trim($key);
                    $val = trim($val, " \t\n\r\0\x0B\"'");
                    if ($key !== '' && getenv($key) === false) {
                        putenv("$key=$val");
                        $_ENV[$key] = $val;
                    }
                }
            }
            break;
        }
    }
}

function getEnvSetting(string $key, string $default = ''): string
{
    loadEnvConfig();
    $val = getenv($key);
    if ($val !== false && $val !== '') {
        return (string)$val;
    }
    if (isset($_SERVER[$key]) && $_SERVER[$key] !== '') {
        return (string)$_SERVER[$key];
    }
    return $default;
}

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

function getDBConnection(): mysqli
{
    $host = getEnvSetting('DB_HOST');
    $user = getEnvSetting('DB_USER');
    $pass = getEnvSetting('DB_PASS');
    $name = getEnvSetting('DB_NAME');
    $port = (int)getEnvSetting('DB_PORT', '3306');

    if ($host === '' || $user === '' || $pass === '' || $name === '') {
        error_log('CRITICAL [INKA-DB]: Faltan variables de entorno de conexión a MariaDB.');
        http_response_code(503);
        exit('Servicio temporalmente no disponible. Contacte al administrador.');
    }

    try {
        $conn = new mysqli($host, $user, $pass, $name, $port);
        $conn->set_charset('utf8mb4');
        return $conn;
    } catch (Throwable $e) {
        error_log('CRITICAL [INKA-DB]: Error de conexión a MariaDB -> ' . $e->getMessage());
        http_response_code(503);
        exit('No fue posible establecer conexión con el servicio de datos.');
    }
}