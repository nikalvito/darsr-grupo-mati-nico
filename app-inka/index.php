<?php
declare(strict_types=1);

require_once 'config.php';
require_once 'security.php';

startSecureSession();
sendSecurityHeaders(false);

if (!isset($_SESSION['carrito']) || !is_array($_SESSION['carrito'])) {
    $_SESSION['carrito'] = [];
}

$conn = getDBConnection();
$mensaje = '';
$tipoMensaje = 'success';

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['producto_id'])) {
    if (!verifyCsrfToken($_POST['csrf_token'] ?? null)) {
        $mensaje = 'Solicitud inválida o sesión expirada. Intente nuevamente.';
        $tipoMensaje = 'error';
    } else {
        $id = (int)$_POST['producto_id'];
        $cantidadSolicitada = max(1, min(100, (int)($_POST['cantidad'] ?? 1)));

        if ($id > 0) {
            $stmtProd = $conn->prepare('SELECT id, stock FROM productos WHERE id = ?');
            $stmtProd->bind_param('i', $id);
            $stmtProd->execute();
            $prodRow = $stmtProd->get_result()->fetch_assoc();

            if ($prodRow) {
                $stockDisponible = (int)$prodRow['stock'];
                $enCarrito = (int)($_SESSION['carrito'][$id] ?? 0);

                if ($stockDisponible <= 0) {
                    $mensaje = 'El producto seleccionado no cuenta con stock disponible.';
                    $tipoMensaje = 'error';
                } elseif (($enCarrito + $cantidadSolicitada) > $stockDisponible) {
                    $_SESSION['carrito'][$id] = $stockDisponible;
                    $mensaje = "Se ajustó al máximo disponible en inventario ({$stockDisponible} unidades).";
                    $tipoMensaje = 'success';
                } else {
                    $_SESSION['carrito'][$id] = $enCarrito + $cantidadSolicitada;
                    $mensaje = 'Producto agregado correctamente al carrito de operaciones.';
                    $tipoMensaje = 'success';
                }
            }
        }
    }
}

$busqueda = trim((string)($_GET['q'] ?? ''));
if (mb_strlen($busqueda) > 100) {
    $busqueda = mb_substr($busqueda, 0, 100);
}

if ($busqueda !== '') {
    $like = '%' . $busqueda . '%';
    $stmt = $conn->prepare('SELECT id, nombre, descripcion, precio, stock FROM productos WHERE nombre LIKE ? OR descripcion LIKE ? ORDER BY id ASC');
    $stmt->bind_param('ss', $like, $like);
    $stmt->execute();
    $resultado = $stmt->get_result();
} else {
    $resultado = $conn->query('SELECT id, nombre, descripcion, precio, stock FROM productos ORDER BY id ASC');
}

$totalItems = array_sum($_SESSION['carrito']);
$csrfToken = getCsrfToken();
?>
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Empresa INKA | Catálogo Comercial y Servicios</title>
    <link rel="stylesheet" href="styles.css">
</head>
<body>
<header>
    <div>
        <h1>EMPRESA INKA</h1>
        <span class="subtitle">Soluciones Financieras y Tecnológicas Corporativas</span>
    </div>
    <nav>
        <a href="index.php">Catálogo</a>
        <a href="carrito.php">Carrito (<?php echo (int)$totalItems; ?>)</a>
        <a href="admin.php">Administración</a>
    </nav>
</header>

<div class="container">
    <?php if ($mensaje !== ''): ?>
        <div class="alert <?php echo $tipoMensaje === 'error' ? 'alert-error' : 'alert-success'; ?>">
            <?php echo e($mensaje); ?>
        </div>
    <?php endif; ?>

    <div class="card">
        <h2>Catálogo de Productos y Servicios Empresariales</h2>
        <p style="color:#475569; margin: 0.4rem 0 1rem;">Seleccione el equipamiento tecnológico o suscripción requerida para su organización.</p>
        <form method="GET" action="index.php" class="search-bar">
            <input type="text" name="q" maxlength="100" placeholder="Buscar por nombre o descripción..." value="<?php echo e($busqueda); ?>">
            <button type="submit" class="btn">Buscar</button>
            <?php if ($busqueda !== ''): ?>
                <a href="index.php" class="btn" style="background:#64748b;">Limpiar</a>
            <?php endif; ?>
        </form>
    </div>

    <div class="grid">
        <?php while ($prod = $resultado->fetch_assoc()): ?>
            <div class="product-card">
                <div>
                    <h3><?php echo e($prod['nombre']); ?></h3>
                    <p><?php echo e($prod['descripcion']); ?></p>
                </div>
                <div>
                    <div class="price">$<?php echo number_format((int)$prod['precio'], 0, ',', '.'); ?> CLP</div>
                    <div class="stock">Stock disponible: <?php echo (int)$prod['stock']; ?> unidades</div>
                    <?php if ((int)$prod['stock'] > 0): ?>
                        <form method="POST" action="index.php">
                            <input type="hidden" name="csrf_token" value="<?php echo e($csrfToken); ?>">
                            <input type="hidden" name="producto_id" value="<?php echo (int)$prod['id']; ?>">
                            <input type="hidden" name="cantidad" value="1">
                            <button type="submit" class="btn">Agregar al carrito</button>
                        </form>
                    <?php else: ?>
                        <span style="color:#dc2626; font-weight:600;">Sin stock</span>
                    <?php endif; ?>
                </div>
            </div>
        <?php endwhile; ?>
    </div>
</div>

<footer>
    Empresa INKA &copy; 2026 — Plataforma Comercial Corporativa
</footer>
</body>
</html>