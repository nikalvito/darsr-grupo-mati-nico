<?php
declare(strict_types=1);

require_once 'config.php';
require_once 'security.php';

startSecureSession();
sendSecurityHeaders(true);

$adminUserConfig = getEnvSetting('ADMIN_USER');
$adminPassHashConfig = getEnvSetting('ADMIN_PASS_HASH');

if (!isset($_SESSION['login_attempts'])) {
    $_SESSION['login_attempts'] = 0;
    $_SESSION['lockout_until'] = 0;
}

$loginError = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'logout') {
    if (verifyCsrfToken($_POST['csrf_token'] ?? null)) {
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
        }
        session_destroy();
        header('Location: admin.php');
        exit;
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'login') {
    $ahora = time();

    if (!verifyCsrfToken($_POST['csrf_token'] ?? null)) {
        $loginError = 'Token de sesión inválido. Recargue la página.';
    } elseif ($adminUserConfig === '' || $adminPassHashConfig === '') {
        error_log('CRITICAL [INKA-AUTH]: Variables ADMIN_USER o ADMIN_PASS_HASH no configuradas.');
        $loginError = 'El módulo de autenticación administrativa no está disponible.';
    } elseif ($ahora < (int)$_SESSION['lockout_until']) {
        $restante = (int)$_SESSION['lockout_until'] - $ahora;
        $loginError = "Demasiados intentos fallidos. Intente nuevamente en {$restante} segundos.";
    } else {
        $usuarioInput = trim((string)($_POST['username'] ?? ''));
        $passwordInput = (string)($_POST['password'] ?? '');

        $userOk = hash_equals($adminUserConfig, $usuarioInput);
        $passOk = password_verify($passwordInput, $adminPassHashConfig);

        if ($userOk && $passOk) {
            session_regenerate_id(true);
            $_SESSION['admin_authenticated'] = true;
            $_SESSION['admin_user'] = $adminUserConfig;
            $_SESSION['login_attempts'] = 0;
            $_SESSION['lockout_until'] = 0;
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
            header('Location: admin.php');
            exit;
        }

        $_SESSION['login_attempts'] = (int)$_SESSION['login_attempts'] + 1;
        if ($_SESSION['login_attempts'] >= 5) {
            $_SESSION['lockout_until'] = $ahora + 60;
        }
        usleep(400000);
        $loginError = 'Credenciales inválidas.';
    }
}

$autenticado = !empty($_SESSION['admin_authenticated']) && $_SESSION['admin_authenticated'] === true;
$resultado = null;

if ($autenticado) {
    $conn = getDBConnection();
    $sql = 'SELECT p.id AS pedido_id, p.fecha, p.total, p.estado,
                   c.nombre, c.rut, c.email, c.telefono, c.direccion
            FROM pedidos p
            INNER JOIN clientes c ON p.cliente_id = c.id
            ORDER BY p.fecha DESC';
    $resultado = $conn->query($sql);
}

$csrfToken = getCsrfToken();
?>
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Empresa INKA | Panel de Administración</title>
    <link rel="stylesheet" href="styles.css">
</head>
<body>
<header>
    <div>
        <h1>EMPRESA INKA — PANEL DE ADMINISTRACIÓN</h1>
        <span class="subtitle">Gestión Interna de Pedidos y Datos de Clientes</span>
    </div>
    <nav>
        <a href="index.php">Catálogo</a>
        <a href="carrito.php">Carrito</a>
        <a href="admin.php">Administración</a>
    </nav>
</header>

<div class="container">
    <?php if (!$autenticado): ?>
        <div class="card login-box">
            <h2>Autenticación de Administrador</h2>
            <p style="color:#475569; margin: 0.4rem 0 1.2rem;">Acceso restringido. El acceso a datos personales está auditado bajo Ley 21.719.</p>

            <?php if ($loginError !== ''): ?>
                <div class="alert alert-error"><?php echo e($loginError); ?></div>
            <?php endif; ?>

            <form method="POST" action="admin.php" autocomplete="off">
                <input type="hidden" name="csrf_token" value="<?php echo e($csrfToken); ?>">
                <input type="hidden" name="action" value="login">
                <div class="form-group">
                    <label for="username">Usuario Administrador</label>
                    <input type="text" id="username" name="username" maxlength="64" required>
                </div>
                <div class="form-group">
                    <label for="password">Contraseña</label>
                    <input type="password" id="password" name="password" maxlength="128" required>
                </div>
                <button type="submit" class="btn">Iniciar Sesión Segura</button>
            </form>
        </div>
    <?php else: ?>
        <div class="card">
            <div class="admin-bar">
                <h2>Listado General de Pedidos y Datos Personales de Clientes</h2>
                <form method="POST" action="admin.php" style="display:inline;">
                    <input type="hidden" name="csrf_token" value="<?php echo e($csrfToken); ?>">
                    <input type="hidden" name="action" value="logout">
                    <button type="submit" class="btn btn-danger">Cerrar Sesión (<?php echo e((string)($_SESSION['admin_user'] ?? 'Admin')); ?>)</button>
                </form>
            </div>

            <table>
                <thead>
                    <tr>
                        <th>ID Pedido</th>
                        <th>Fecha</th>
                        <th>Cliente</th>
                        <th>RUT</th>
                        <th>Correo</th>
                        <th>Teléfono</th>
                        <th>Dirección</th>
                        <th>Total</th>
                        <th>Estado</th>
                    </tr>
                </thead>
                <tbody>
                    <?php while ($row = $resultado->fetch_assoc()): ?>
                        <tr>
                            <td>#<?php echo (int)$row['pedido_id']; ?></td>
                            <td><?php echo e($row['fecha']); ?></td>
                            <td><?php echo e($row['nombre']); ?></td>
                            <td><?php echo e($row['rut']); ?></td>
                            <td><?php echo e($row['email']); ?></td>
                            <td><?php echo e($row['telefono']); ?></td>
                            <td><?php echo e($row['direccion']); ?></td>
                            <td>$<?php echo number_format((int)$row['total'], 0, ',', '.'); ?></td>
                            <td><?php echo e($row['estado']); ?></td>
                        </tr>
                    <?php endwhile; ?>
                </tbody>
            </table>
        </div>
    <?php endif; ?>
</div>
</body>
</html>