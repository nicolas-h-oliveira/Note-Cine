<?php
ini_set('display_errors', 0);

if (session_status() === PHP_SESSION_NONE) {
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => false,
        'httponly' => true,
        'samesite' => 'Lax'
    ]);
    session_start();
}

header('Content-Type: application/json; charset=utf-8');

$host = '127.0.0.1';
$dbname = getenv('NOTECINE_DB_NAME') ?: 'filmezim';
$user = 'root';
$pass = '';

try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $user, $pass);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
} catch (PDOException $e) {
    echo json_encode(['success' => false, 'message' => 'Erro crítico: Falha ao conectar no banco de dados filmezim.']);
    exit;
}

function ensureReviewsSchema(PDO $pdo) {
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;

    try {
        $col = $pdo->query("SHOW COLUMNS FROM reviews LIKE 'rating'")->fetch(PDO::FETCH_ASSOC);
        if (!$col) {
            return;
        }

        $type = strtolower((string)$col['Type']);
        $needsDecimal = strpos($type, 'decimal') === false && strpos($type, 'float') === false && strpos($type, 'double') === false;

        if ($needsDecimal) {
            try {
                $pdo->exec('ALTER TABLE reviews DROP CONSTRAINT `rating`');
            } catch (PDOException $ignored) {
            }
            $pdo->exec('ALTER TABLE reviews MODIFY COLUMN rating DECIMAL(3,1) NULL');
            try {
                $pdo->exec('ALTER TABLE reviews ADD CONSTRAINT reviews_rating_range CHECK (rating IS NULL OR (rating >= 0 AND rating <= 10))');
            } catch (PDOException $ignored) {
            }
        }
    } catch (PDOException $ignored) {
    }
}

ensureReviewsSchema($pdo);

// Suporte para JSON vindo no corpo da requisição (fetch)
$json_input = json_decode(file_get_contents('php://input'), true);
if (is_array($json_input)) {
    $_POST = array_merge($_POST, $json_input);
}

$action = $_GET['action'] ?? $_POST['action'] ?? '';

require_once __DIR__ . '/profile_schema.php';
if (in_array($action, ['get_profile_data', 'save_profile', 'save_decor', 'remove_decor'], true)) {
    try {
        ensureProfileSchema($pdo);
    } catch (PDOException $error) {
        echo json_encode(['success' => false, 'message' => 'Não foi possível atualizar os campos do perfil. Verifique a permissão ALTER do banco de dados.']);
        exit;
    }
}

// --- FUNÇÕES DE AJUDA E SEGURANÇA ---

/**
 * NORMALIZA O IDENTIFICADOR DO FILME PARA O FORMATO COMPOSITE
 * Formatos aceitos:
 *   - "movie:550" (já normalizado)
 *   - "tv:1234" (já normalizado)
 *   - "550" (assume movie)
 *   - "1234" (assume movie)
 * 
 * Retorna sempre: "media_type:id"
 */
function normalizeMovieId($rawId, $mediaType = 'movie') {
    if (empty($rawId)) {
        return null;
    }

    $rawId = trim((string)$rawId);
    
    // Se já tem o formato "type:id", retorna como está
    if (strpos($rawId, ':') !== false) {
        list($type, $id) = explode(':', $rawId, 2);
        $type = strtolower(trim($type));
        $id = trim($id);
        
        if (!empty($id) && in_array($type, ['movie', 'tv', 'anime'])) {
            return "{$type}:{$id}";
        }
    }
    
    // Caso contrário, combina com o media_type fornecido
    $mediaType = strtolower($mediaType ?? 'movie');
    if (!in_array($mediaType, ['movie', 'tv', 'anime'])) {
        $mediaType = 'movie';
    }
    
    return "{$mediaType}:{$rawId}";
}

/**
 * DECODIFICA O COMPOSITE ID
 * Entrada: "movie:550"
 * Saída: ['type' => 'movie', 'id' => '550']
 */
function parseMovieId($compositeId) {
    if (empty($compositeId)) {
        return ['type' => 'movie', 'id' => ''];
    }

    if (strpos($compositeId, ':') !== false) {
        list($type, $id) = explode(':', $compositeId, 2);
        return [
            'type' => strtolower(trim($type)),
            'id' => trim($id)
        ];
    }

    return ['type' => 'movie', 'id' => $compositeId];
}

function getUserId() {
    if (!isset($_SESSION['user_id'])) {
        echo json_encode(['success' => false, 'message' => 'Não autenticado. Por favor, faça login.']);
        exit;
    }
    return $_SESSION['user_id'];
}

function requireAdmin($pdo) {
    $userId = getUserId();
    $stmt = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $role = $stmt->fetchColumn();

    if ($role !== 'admin') {
        echo json_encode(['success' => false, 'message' => 'Acesso negado. Apenas administradores podem realizar esta ação.']);
        exit;
    }
    return $userId;
}

function validateAndUploadFile($fileInput, $prefix, $userId) {
    if (!isset($_FILES[$fileInput]) || $_FILES[$fileInput]['error'] !== UPLOAD_ERR_OK) {
        return null;
    }

    $ext = strtolower(pathinfo($_FILES[$fileInput]['name'], PATHINFO_EXTENSION));
    $allowedExtensions = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

    if (!in_array($ext, $allowedExtensions)) {
        echo json_encode(['success' => false, 'message' => 'Extensão de arquivo não permitida. Use apenas JPG, PNG, GIF ou WEBP.']);
        exit;
    }

    $fileName = $prefix . '_' . $userId . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $destPath = __DIR__ . '/uploads/' . $fileName;

    if (!is_dir(__DIR__ . '/uploads')) {
        mkdir(__DIR__ . '/uploads', 0755, true);
    }

    if (move_uploaded_file($_FILES[$fileInput]['tmp_name'], $destPath)) {
        return ['url' => 'uploads/' . $fileName, 'ext' => $ext];
    }

    return null;
}

// 1. SISTEMA DE LOGIN (COM MIGRAÇÃO AUTOMÁTICA DE SENHA)
if ($action === 'login') {
    $login_input = $_POST['login'] ?? '';
    $password_input = $_POST['password'] ?? '';

    if (empty($login_input) || empty($password_input)) {
        echo json_encode(['success' => false, 'message' => 'Preencha todos os campos.']);
        exit;
    }

    $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ? OR email = ?");
    $stmt->execute([$login_input, $login_input]);
    $user_data = $stmt->fetch(PDO::FETCH_ASSOC);

    if ($user_data) {
        $isAuthenticated = false;

        // 1. Tenta verificar por Hash Criptografada
        if (password_verify($password_input, $user_data['password_hash'])) {
            $isAuthenticated = true;
        } 
        // 2. Compatibilidade temporária com senhas antigas em texto puro
        else if ($password_input === $user_data['password_hash']) {
            $isAuthenticated = true;

            // Criptografa e atualiza no banco automaticamente no login
            $newHash = password_hash($password_input, PASSWORD_DEFAULT);
            $updateStmt = $pdo->prepare("UPDATE users SET password_hash = ? WHERE id = ?");
            $updateStmt->execute([$newHash, $user_data['id']]);
        }

        if ($isAuthenticated) {
            if ($user_data['status'] !== 'approved') {
                echo json_encode(['success' => false, 'message' => 'Sua conta ainda está aguardando aprovação.']);
                exit;
            }
            
            $_SESSION['user_id'] = $user_data['id'];
            $_SESSION['username'] = $user_data['username'];
            $_SESSION['user_role'] = $user_data['role'];

            echo json_encode([
                'success' => true, 
                'message' => 'Login realizado com sucesso!',
                'user' => [
                    'id' => $user_data['id'],
                    'username' => $user_data['username'],
                    'role' => $user_data['role']
                ]
            ]);
        } else {
            echo json_encode(['success' => false, 'message' => 'Senha incorreta.']);
        }
    } else {
        echo json_encode(['success' => false, 'message' => 'Usuário não encontrado.']);
    }
    exit;
}

// 1.1 LOGOUT
if ($action === 'logout') {
    $_SESSION = [];
    if (ini_get("session.use_cookies")) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000,
            $params["path"], $params["domain"],
            $params["secure"], $params["httponly"]
        );
    }
    session_destroy();
    echo json_encode(['success' => true, 'message' => 'Sessão encerrada com sucesso.']);
    exit;
}

// 2. SISTEMA DE REGISTRO
if ($action === 'register') {
    $username = trim($_POST['username'] ?? '');
    $email = trim($_POST['email'] ?? '');
    $password = $_POST['password'] ?? '';

    if (empty($username) || empty($email) || empty($password)) {
        echo json_encode(['success' => false, 'message' => 'Preencha todos os campos para criar a conta.']);
        exit;
    }

    $stmt = $pdo->prepare("SELECT username, email FROM users WHERE username = ? OR email = ?");
    $stmt->execute([$username, $email]);
    $existing = $stmt->fetch(PDO::FETCH_ASSOC);

    if ($existing) {
        if (strcasecmp($existing['email'], $email) === 0) {
            echo json_encode(['success' => false, 'message' => 'Este e-mail já está cadastrado.']);
        } else {
            echo json_encode(['success' => false, 'message' => 'Este nome de usuário já está em uso.']);
        }
        exit;
    }

    $hashedPassword = password_hash($password, PASSWORD_DEFAULT);

    $stmt = $pdo->prepare("INSERT INTO users (username, email, password_hash, role, status) VALUES (?, ?, ?, 'user', 'approved')");
    if ($stmt->execute([$username, $email, $hashedPassword])) {
        echo json_encode(['success' => true, 'message' => 'Conta criada com sucesso! Faça login.']);
    } else {
        echo json_encode(['success' => false, 'message' => 'Erro interno ao tentar criar a conta.']);
    }
    exit;
}

// 3. RETORNAR USUÁRIOS (ADMIN APENAS)
if ($action === 'get_users') {
    requireAdmin($pdo);
    $stmt = $pdo->query("SELECT id, username, email, role, status FROM users ORDER BY id DESC");
    $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
    echo json_encode(['success' => true, 'users' => $users]);
    exit;
}

// 4. ATUALIZAR USUÁRIO (ADMIN APENAS)
if ($action === 'update_user') {
    requireAdmin($pdo);
    $id = $_POST['id'] ?? '';
    $role = $_POST['role'] ?? '';
    $status = $_POST['status'] ?? '';

    $stmt = $pdo->prepare("UPDATE users SET role = ?, status = ? WHERE id = ?");
    if ($stmt->execute([$role, $status, $id])) {
        if (isset($_SESSION['user_id']) && (int)$_SESSION['user_id'] === (int)$id) {
            $_SESSION['user_role'] = $role;
        }
        echo json_encode(['success' => true, 'message' => 'Usuário atualizado com sucesso.']);
    } else {
        echo json_encode(['success' => false, 'message' => 'Erro ao atualizar.']);
    }
    exit;
}

// 5. OBTER USUÁRIO ATUAL
if ($action === 'get_current_user') {
    $userId = getUserId();
    $stmt = $pdo->prepare("SELECT id, username, email, role, status, bio, avatar_url, banner_url, banner_type, profile_effect, avatar_frame, accent_color FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $user_data = $stmt->fetch(PDO::FETCH_ASSOC);

    if ($user_data) {
        $_SESSION['user_role'] = $user_data['role'];
        $_SESSION['username'] = $user_data['username'];
        echo json_encode(['success' => true, 'user' => $user_data]);
    } else {
        echo json_encode(['success' => false, 'message' => 'Usuário não encontrado.']);
    }
    exit;
}

// 6. BUSCA DE USUÁRIOS
if ($action === 'search_users') {
    $query = trim($_GET['query'] ?? '');
    if (strlen($query) < 1) {
        echo json_encode(['success' => true, 'users' => []]);
        exit;
    }

    $stmt = $pdo->prepare("
        SELECT u.id, u.username, u.role, u.avatar_url, u.banner_url,
               (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) as fav_count,
               (SELECT COUNT(*) FROM top_movies tm WHERE tm.user_id = u.id) as movie_count,
               (SELECT COUNT(*) FROM reviews r WHERE r.user_id = u.id) as review_count
        FROM users u 
        WHERE u.username LIKE ? OR u.email LIKE ?
        LIMIT 10
    ");
    $stmt->execute(["%$query%", "%$query%"]);
    $users = $stmt->fetchAll(PDO::FETCH_ASSOC);
    echo json_encode(['success' => true, 'users' => $users]);
    exit;
}

// 7. DADOS DE PERFIL DE QUALQUER USUÁRIO
if ($action === 'get_profile_data') {
    $username = trim($_GET['username'] ?? '');

    if (empty($username)) {
        if (!isset($_SESSION['user_id'])) {
            echo json_encode(['success' => false, 'message' => 'Não autenticado.']);
            exit;
        }
        $userId = $_SESSION['user_id'];
        $stmt = $pdo->prepare("SELECT * FROM users WHERE id = ?");
        $stmt->execute([$userId]);
    } else {
        $stmt = $pdo->prepare("SELECT * FROM users WHERE username = ?");
        $stmt->execute([$username]);
    }

    $user_data = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$user_data) {
        echo json_encode(['success' => false, 'message' => 'Usuário não encontrado.']);
        exit;
    }

    $profileUserId = $user_data['id'];

    $stmt = $pdo->prepare("SELECT movie_id, title, poster_url, media_type FROM favorites WHERE user_id = ? ORDER BY id DESC");
    $stmt->execute([$profileUserId]);
    $favorites = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $stmt = $pdo->prepare("SELECT movie_id, slot_position, title, poster_url, media_type FROM top_movies WHERE user_id = ? ORDER BY slot_position ASC");
    $stmt->execute([$profileUserId]);
    $top_movies = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $stmt = $pdo->prepare("SELECT slot_position, character_name, work_origin, image_url FROM top_characters WHERE user_id = ? ORDER BY slot_position ASC");
    $stmt->execute([$profileUserId]);
    $top_characters = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $stmt = $pdo->prepare("SELECT id, movie_id, rating, title, review_text, created_at FROM reviews WHERE user_id = ? ORDER BY id DESC");
    $stmt->execute([$profileUserId]);
    $reviews = $stmt->fetchAll(PDO::FETCH_ASSOC);
    foreach ($reviews as &$reviewRow) {
        $reviewRow['text'] = $reviewRow['review_text'];
        $reviewRow['date'] = $reviewRow['created_at'];
        $reviewRow['username'] = $user_data['username'];
    }
    unset($reviewRow);

    $stmt = $pdo->prepare('SELECT movie_id, rating FROM movie_ratings WHERE user_id = ? ORDER BY id DESC');
    $stmt->execute([$profileUserId]);
    $ratings = $stmt->fetchAll(PDO::FETCH_ASSOC);

    echo json_encode([
        'success' => true,
        'user' => [
            'id' => $user_data['id'],
            'username' => $user_data['username'],
            'display_name' => $user_data['display_name'],
            'role' => $user_data['role'],
            'bio' => $user_data['bio'],
            'avatar_url' => $user_data['avatar_url'],
            'banner_url' => $user_data['banner_url'],
            'banner_type' => $user_data['banner_type'],
            'banner_position_x' => (int)$user_data['banner_position_x'],
            'banner_position_y' => (int)$user_data['banner_position_y'],
            'banner_fit' => $user_data['banner_fit'],
            'profile_background' => $user_data['profile_background'],
            'profile_effect' => $user_data['profile_effect'],
            'avatar_frame' => $user_data['avatar_frame'],
            'accent_color' => $user_data['accent_color'],
            'created_at' => $user_data['created_at']
        ],
        'favorites' => $favorites,
        'top_movies' => $top_movies,
        'top_characters' => $top_characters,
        'reviews' => $reviews,
        'ratings' => $ratings
    ]);
    exit;
}

// 8. SALVAR BIO E FOTO DE PERFIL
if ($action === 'save_profile') {
    $userId = getUserId();
    $bio = trim($_POST['bio'] ?? '');
    $name = trim($_POST['name'] ?? $_POST['username'] ?? '');
    $displayName = trim($_POST['display_name'] ?? '');
    if (mb_strlen($name) > 50 || mb_strlen($displayName) > 80) {
        echo json_encode(['success' => false, 'message' => 'Use até 50 caracteres no usuário e 80 no nome de exibição.']);
        exit;
    }
    
    // Se o usuário solicitou alteração do nome de usuário
    if (!empty($name)) {
        // Verifica se outro usuário já usa esse nome
        $checkStmt = $pdo->prepare("SELECT id FROM users WHERE username = ? AND id != ?");
        $checkStmt->execute([$name, $userId]);
        if ($checkStmt->fetch()) {
            echo json_encode(['success' => false, 'message' => 'Este nome de usuário já está em uso.']);
            exit;
        }

        $stmt = $pdo->prepare("UPDATE users SET username = ? WHERE id = ?");
        $stmt->execute([$name, $userId]);
        $_SESSION['username'] = $name;
    }

    $uploadResult = validateAndUploadFile('avatar', 'avatar', $userId);
    $avatar_url = $uploadResult ? $uploadResult['url'] : null;

    if ($avatar_url !== null) {
        $stmt = $pdo->prepare("UPDATE users SET bio = ?, avatar_url = ? WHERE id = ?");
        $stmt->execute([$bio, $avatar_url, $userId]);
    } else {
        $stmt = $pdo->prepare("UPDATE users SET bio = ? WHERE id = ?");
        $stmt->execute([$bio, $userId]);
    }

    if (array_key_exists('display_name', $_POST)) {
        $stmt = $pdo->prepare('UPDATE users SET display_name = ? WHERE id = ?');
        $stmt->execute([$displayName ?: null, $userId]);
    }

    // Busca usuário atualizado para retornar na resposta
    $stmt = $pdo->prepare("SELECT id, username, email, role, status, bio, avatar_url, banner_url, banner_type, profile_effect, avatar_frame, accent_color FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $updatedUser = $stmt->fetch(PDO::FETCH_ASSOC);

    echo json_encode([
        'success' => true,
        'message' => 'Perfil salvo com sucesso.',
        'user' => $updatedUser
    ]);
    exit;
}

// 9. SALVAR DECORAÇÃO DE PERFIL
if ($action === 'save_decor') {
    $userId = getUserId();

    $stmt = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $role = $stmt->fetchColumn();
    
    $isPremium = in_array($role, ['cinefilo', 'vip', 'admin', 'nitro']);
    if (!$isPremium) {
        echo json_encode(['success' => false, 'message' => 'Acesso negado. Apenas membros premium podem decorar o perfil.']);
        exit;
    }

    $frame = $_POST['frame'] ?? 'none';
    $effect = $_POST['effect'] ?? 'none';
    $accent = $_POST['accent'] ?? '#3B82F6';
    if (!in_array($frame, ['none', 'gold', 'blue', 'neon', 'rainbow'], true)
        || !in_array($effect, ['none', 'glow', 'neon', 'rainbow', 'particles', 'shine', 'fire', 'ice', 'galaxy'], true)
        || !preg_match('/^#[0-9a-fA-F]{6}$/', $accent)) {
        echo json_encode(['success' => false, 'message' => 'Selecione uma decoração válida.']);
        exit;
    }
    $positionX = max(0, min(100, (int)($_POST['banner_position_x'] ?? 50)));
    $positionY = max(0, min(100, (int)($_POST['banner_position_y'] ?? 50)));
    $bannerFit = ($_POST['banner_fit'] ?? 'cover') === 'contain' ? 'contain' : 'cover';
    $background = $_POST['profile_background'] ?? 'midnight';
    if (!in_array($background, ['midnight', 'slate', 'aurora'], true)) $background = 'midnight';

    $uploadResult = validateAndUploadFile('banner', 'banner', $userId);
    $banner_url = $uploadResult ? $uploadResult['url'] : null;
    $banner_type = ($uploadResult && $uploadResult['ext'] === 'gif') ? 'gif' : 'image';

    if ($banner_url !== null) {
        $stmt = $pdo->prepare("UPDATE users SET avatar_frame = ?, profile_effect = ?, accent_color = ?, banner_url = ?, banner_type = ? WHERE id = ?");
        $stmt->execute([$frame, $effect, $accent, $banner_url, $banner_type, $userId]);
    } else {
        $stmt = $pdo->prepare("UPDATE users SET avatar_frame = ?, profile_effect = ?, accent_color = ? WHERE id = ?");
        $stmt->execute([$frame, $effect, $accent, $userId]);
    }

    $avatarUpload = validateAndUploadFile('avatar', 'avatar', $userId);
    if ($avatarUpload) {
        $stmt = $pdo->prepare('UPDATE users SET avatar_url = ? WHERE id = ?');
        $stmt->execute([$avatarUpload['url'], $userId]);
    }
    $stmt = $pdo->prepare('UPDATE users SET banner_position_x = ?, banner_position_y = ?, banner_fit = ?, profile_background = ? WHERE id = ?');
    $stmt->execute([$positionX, $positionY, $bannerFit, $background, $userId]);

    echo json_encode(['success' => true, 'message' => 'Decorações salvas com sucesso.']);
    exit;
}

// 10. REMOVER DECORAÇÕES
if ($action === 'remove_decor') {
    $userId = getUserId();
    $stmt = $pdo->prepare("UPDATE users SET avatar_frame = 'none', profile_effect = 'none', accent_color = '#3B82F6', banner_url = NULL, banner_type = 'image', banner_position_x = 50, banner_position_y = 50, banner_fit = 'cover', profile_background = 'midnight' WHERE id = ?");
    $stmt->execute([$userId]);
    echo json_encode(['success' => true, 'message' => 'Decorações removidas.']);
    exit;
}

// 10.5. CHECAR ESTADO INICIAL DOS BOTÕES
if ($action === 'check_movie_status') {
    $userId = getUserId();
    $movieId = $_GET['movie_id'] ?? $_GET['movieId'] ?? '';
    $mediaType = $_GET['media_type'] ?? $_GET['type'] ?? 'movie';

    if (empty($movieId)) {
        echo json_encode(['success' => true, 'is_favorite' => false, 'in_profile' => false]);
        exit;
    }

    // Normaliza para composite ID
    $compositeId = normalizeMovieId($movieId, $mediaType);

    $stmt = $pdo->prepare("SELECT id FROM favorites WHERE user_id = ? AND movie_id = ?");
    $stmt->execute([$userId, $compositeId]);
    $isFav = (bool)$stmt->fetch();

    $stmt = $pdo->prepare("SELECT id FROM top_movies WHERE user_id = ? AND movie_id = ?");
    $stmt->execute([$userId, $compositeId]);
    $inProfile = (bool)$stmt->fetch();

    echo json_encode(['success' => true, 'is_favorite' => $isFav, 'in_profile' => $inProfile]);
    exit;
}

// 11. FAVORITAR / DESFAVORITAR
if ($action === 'toggle_favorite') {
    $userId = getUserId();
    $movieId = $_POST['movie_id'] ?? $_POST['movieId'] ?? '';
    $mediaType = $_POST['media_type'] ?? 'movie';
    $title = $_POST['title'] ?? 'Sem Título';
    $poster_url = $_POST['poster_path'] ?? $_POST['poster_url'] ?? '';

    if (empty($movieId)) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido.']);
        exit;
    }

    // Normaliza para composite ID
    $compositeId = normalizeMovieId($movieId, $mediaType);
    $parsed = parseMovieId($compositeId);

    $stmt = $pdo->prepare("SELECT id FROM favorites WHERE user_id = ? AND movie_id = ?");
    $stmt->execute([$userId, $compositeId]);
    $fav = $stmt->fetch();

    if ($fav) {
        $stmt = $pdo->prepare("DELETE FROM favorites WHERE user_id = ? AND movie_id = ?");
        $stmt->execute([$userId, $compositeId]);
        echo json_encode(['success' => true, 'is_favorite' => false, 'message' => 'Removido dos favoritos.']);
    } else {
        $stmt = $pdo->prepare("INSERT INTO favorites (user_id, movie_id, title, poster_url, media_type) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $compositeId, $title, $poster_url, $parsed['type']]);
        echo json_encode(['success' => true, 'is_favorite' => true, 'message' => 'Adicionado aos favoritos.']);
    }
    exit;
}

// 12. ADICIONAR AO PERFIL (Slot Automático de 1 a 5)
if ($action === 'add_top_movie') {
    $userId = getUserId();
    $movieId = $_POST['movie_id'] ?? $_POST['movieId'] ?? '';
    $mediaType = $_POST['media_type'] ?? 'movie';
    $title = $_POST['title'] ?? 'Sem Título';
    $poster_url = $_POST['poster_path'] ?? $_POST['poster_url'] ?? '';

    if (empty($movieId)) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido ou não enviado.']);
        exit;
    }

    // NORMALIZA O ID PARA O FORMATO COMPOSITE: "media_type:id"
    $compositeId = normalizeMovieId($movieId, $mediaType);

    if (empty($compositeId)) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido.']);
        exit;
    }

    // Verifica se já existe
    $stmt = $pdo->prepare("SELECT id FROM top_movies WHERE user_id = ? AND movie_id = ?");
    $stmt->execute([$userId, $compositeId]);
    if ($stmt->fetch()) {
        echo json_encode(['success' => true, 'message' => 'Este filme já está no seu perfil.']);
        exit;
    }

    // Identifica o plano do usuário
    $stmt = $pdo->prepare("SELECT role FROM users WHERE id = ?");
    $stmt->execute([$userId]);
    $role = strtolower($stmt->fetchColumn() ?: 'user');

    $unlimited = false;
    $maxSlots = 5;

    if ($role === 'admin') {
        $unlimited = true;
    } elseif ($role === 'nitro') {
        $maxSlots = 7;
    } elseif ($role === 'cinefilo' || $role === 'vip') {
        $maxSlots = 10;
    }

    // Encontra um slot livre
    $stmt = $pdo->prepare("SELECT slot_position FROM top_movies WHERE user_id = ?");
    $stmt->execute([$userId]);
    $slots = $stmt->fetchAll(PDO::FETCH_COLUMN);
    
    $freeSlot = null;
    $searchLimit = $unlimited ? max(1000, count($slots) + 1) : $maxSlots;

    for ($i = 1; $i <= $searchLimit; $i++) {
        if (!in_array((string)$i, array_map('strval', $slots))) {
            $freeSlot = $i;
            break;
        }
    }

    if ($freeSlot === null && !$unlimited) {
        echo json_encode(['success' => false, 'message' => "Seu perfil atingiu o limite de {$maxSlots} filmes. Remova algum antes."]);
        exit;
    }
    
    if ($freeSlot === null && $unlimited) {
        $freeSlot = count($slots) + 1;
    }

    // Insere com o composite ID
    $parsed = parseMovieId($compositeId);
    $stmt = $pdo->prepare("INSERT INTO top_movies (user_id, movie_id, slot_position, title, poster_url, media_type) VALUES (?, ?, ?, ?, ?, ?)");
    $stmt->execute([$userId, $compositeId, $freeSlot, $title, $poster_url, $parsed['type']]);
    
    echo json_encode(['success' => true, 'message' => 'Adicionado ao seu perfil com sucesso!']);
    exit;
}

// 12.5. REMOVER DO PERFIL
if ($action === 'remove_top_movie') {
    $userId = getUserId();
    $movieId = $_POST['movie_id'] ?? $_POST['movieId'] ?? '';
    $mediaType = $_POST['media_type'] ?? 'movie';

    if (empty($movieId)) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido.']);
        exit;
    }

    // Normaliza para composite ID
    $compositeId = normalizeMovieId($movieId, $mediaType);

    $stmt = $pdo->prepare("DELETE FROM top_movies WHERE user_id = ? AND movie_id = ?");
    $stmt->execute([$userId, $compositeId]);
    
    echo json_encode(['success' => true, 'message' => 'Removido do perfil.']);
    exit;
}

// 12.9 ADICIONAR / REMOVER ESPECIFICANDO SLOT
if ($action === 'toggle_top_movie') {
    $userId = getUserId();
    $movieId = $_POST['movie_id'] ?? $_POST['movieId'] ?? '';
    $mediaType = $_POST['media_type'] ?? 'movie';
    $slotPosition = (int)($_POST['slot_position'] ?? $_POST['slot'] ?? 1);
    $title = $_POST['title'] ?? 'Sem Título';
    $poster_url = $_POST['poster_path'] ?? $_POST['poster_url'] ?? '';

    if (empty($movieId)) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido.']);
        exit;
    }

    // Normaliza para composite ID
    $compositeId = normalizeMovieId($movieId, $mediaType);
    $parsed = parseMovieId($compositeId);

    $stmt = $pdo->prepare("SELECT id FROM top_movies WHERE user_id = ? AND movie_id = ?");
    $stmt->execute([$userId, $compositeId]);
    $exists = $stmt->fetch();

    if ($exists) {
        $stmt = $pdo->prepare("DELETE FROM top_movies WHERE user_id = ? AND movie_id = ?");
        $stmt->execute([$userId, $compositeId]);
        echo json_encode(['success' => true, 'added' => false, 'message' => 'Removido do seu perfil.']);
    } else {
        $stmt = $pdo->prepare('SELECT role FROM users WHERE id = ?');
        $stmt->execute([$userId]);
        $limit = profilePlanLimit((string)$stmt->fetchColumn());
        $stmt = $pdo->prepare('SELECT COUNT(*) FROM top_movies WHERE user_id = ? AND slot_position <> ?');
        $stmt->execute([$userId, $slotPosition]);
        if ($slotPosition < 1 || ($limit !== null && (int)$stmt->fetchColumn() >= $limit)) {
            echo json_encode(['success' => false, 'message' => 'Você atingiu o limite de filmes do seu plano.']);
            exit;
        }
        $stmt = $pdo->prepare("DELETE FROM top_movies WHERE user_id = ? AND slot_position = ?");
        $stmt->execute([$userId, $slotPosition]);

        $stmt = $pdo->prepare("INSERT INTO top_movies (user_id, movie_id, slot_position, title, poster_url, media_type) VALUES (?, ?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $compositeId, $slotPosition, $title, $poster_url, $parsed['type']]);
        echo json_encode(['success' => true, 'added' => true, 'message' => 'Adicionado ao seu perfil.']);
    }
    exit;
}

// 12.10 LIMPAR TODO O PERFIL
if ($action === 'clear_profile') {
    $userId = getUserId();
    
    $stmt = $pdo->prepare("DELETE FROM top_movies WHERE user_id = ?");
    $stmt->execute([$userId]);
    
    echo json_encode(['success' => true, 'message' => 'Perfil limpo com sucesso. Todos os filmes foram removidos.']);
    exit;
}

// 13. PERSONAGEM FAVORITO
if ($action === 'save_character') {
    $userId = getUserId();
    $slotPosition = (int)($_POST['slot_position'] ?? 0);
    $name = trim($_POST['name'] ?? '');
    $work = trim($_POST['work'] ?? '');

    if (empty($name) || mb_strlen($name) > 100 || mb_strlen($work) > 100 || $slotPosition < 0) {
        echo json_encode(['success' => false, 'message' => 'Informe um nome e uma origem com até 100 caracteres e uma posição válida.']);
        exit;
    }

    $stmt = $pdo->prepare("SELECT id, image_url FROM top_characters WHERE user_id = ? AND slot_position = ?");
    $stmt->execute([$userId, $slotPosition]);
    $existing = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$existing) {
        $stmt = $pdo->prepare('SELECT role FROM users WHERE id = ?');
        $stmt->execute([$userId]);
        $limit = profilePlanLimit((string)$stmt->fetchColumn());
        $stmt = $pdo->prepare('SELECT COUNT(*) FROM top_characters WHERE user_id = ?');
        $stmt->execute([$userId]);
        if ($limit !== null && (int)$stmt->fetchColumn() >= $limit) {
            echo json_encode(['success' => false, 'message' => 'Você atingiu o limite de personagens do seu plano.']);
            exit;
        }
    }

    $uploadResult = validateAndUploadFile('char_image', 'char', $userId);
    $image_url = $uploadResult ? $uploadResult['url'] : null;
    if ($existing) {
        if ($image_url === null) $image_url = $existing['image_url'];
        $stmt = $pdo->prepare("UPDATE top_characters SET character_name = ?, work_origin = ?, image_url = ? WHERE user_id = ? AND slot_position = ?");
        $stmt->execute([$name, $work, $image_url, $userId, $slotPosition]);
    } else {
        if (!$image_url) {
            echo json_encode(['success' => false, 'message' => 'Selecione uma imagem para o personagem.']);
            exit;
        }
        $stmt = $pdo->prepare("INSERT INTO top_characters (user_id, slot_position, character_name, work_origin, image_url) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $slotPosition, $name, $work, $image_url]);
    }

    echo json_encode(['success' => true, 'message' => 'Personagem salvo com sucesso.', 'image' => $image_url]);
    exit;
}

// 14. REMOVER PERSONAGEM
if ($action === 'delete_character') {
    $userId = getUserId();
    $slotPosition = (int)($_POST['slot_position'] ?? 0);

    $stmt = $pdo->prepare("DELETE FROM top_characters WHERE user_id = ? AND slot_position = ?");
    $stmt->execute([$userId, $slotPosition]);
    echo json_encode(['success' => true, 'message' => 'Personagem removido.']);
    exit;
}

// 15. CRÍTICAS
if ($action === 'add_review') {
    $userId = getUserId();
    $movieId = $_POST['movie_id'] ?? $_POST['movieId'] ?? '';
    $mediaType = $_POST['media_type'] ?? 'movie';
    $rating = (float)($_POST['rating'] ?? 0);
    $title = trim($_POST['title'] ?? '');
    $text = trim($_POST['text'] ?? $_POST['review_text'] ?? '');

    if (empty($movieId) || empty($title) || empty($text)) {
        echo json_encode(['success' => false, 'message' => 'Preencha todos os campos da crítica.']);
        exit;
    }

    if ($rating < 0 || $rating > 10) {
        echo json_encode(['success' => false, 'message' => 'A nota deve estar entre 0 e 10.']);
        exit;
    }

    $compositeId = normalizeMovieId($movieId, $mediaType);
    if (!$compositeId) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido.']);
        exit;
    }

    try {
        $stmt = $pdo->prepare("INSERT INTO reviews (user_id, movie_id, rating, title, review_text) VALUES (?, ?, ?, ?, ?)");
        $stmt->execute([$userId, $compositeId, $rating, $title, $text]);
        echo json_encode(['success' => true, 'message' => 'Crítica publicada com sucesso.', 'id' => (int)$pdo->lastInsertId()]);
    } catch (PDOException $e) {
        echo json_encode(['success' => false, 'message' => 'Erro ao salvar crítica no banco de dados.', 'detail' => $e->getMessage()]);
    }
    exit;
}

if ($action === 'update_review') {
    $userId = getUserId();
    $reviewId = $_POST['id'] ?? '';
    $rating = (float)($_POST['rating'] ?? 0);
    $title = trim($_POST['title'] ?? '');
    $text = trim($_POST['text'] ?? $_POST['review_text'] ?? '');

    if (empty($reviewId) || empty($title) || empty($text)) {
        echo json_encode(['success' => false, 'message' => 'Preencha todos os campos.']);
        exit;
    }

    if ($rating < 0 || $rating > 10) {
        echo json_encode(['success' => false, 'message' => 'A nota deve estar entre 0 e 10.']);
        exit;
    }

    try {
        $stmt = $pdo->prepare("UPDATE reviews SET rating = ?, title = ?, review_text = ? WHERE id = ? AND user_id = ?");
        $stmt->execute([$rating, $title, $text, $reviewId, $userId]);
        if ($stmt->rowCount() === 0) {
            echo json_encode(['success' => false, 'message' => 'Crítica não encontrada ou você não tem permissão para editá-la.']);
        } else {
            echo json_encode(['success' => true, 'message' => 'Crítica atualizada com sucesso.']);
        }
    } catch (PDOException $e) {
        echo json_encode(['success' => false, 'message' => 'Erro ao atualizar crítica.', 'detail' => $e->getMessage()]);
    }
    exit;
}

if ($action === 'delete_review') {
    $userId = getUserId();
    $reviewId = $_POST['id'] ?? '';

    try {
        $stmt = $pdo->prepare("DELETE FROM reviews WHERE id = ? AND user_id = ?");
        $stmt->execute([$reviewId, $userId]);
        echo json_encode(['success' => true, 'message' => 'Crítica excluída com sucesso.']);
    } catch (PDOException $e) {
        echo json_encode(['success' => false, 'message' => 'Erro ao excluir crítica.', 'detail' => $e->getMessage()]);
    }
    exit;
}

if ($action === 'get_movie_reviews') {
    $movieId = $_GET['movie_id'] ?? $_GET['movieId'] ?? '';
    $mediaType = $_GET['media_type'] ?? 'movie';
    if (empty($movieId)) {
        echo json_encode(['success' => false, 'message' => 'ID do filme inválido.']);
        exit;
    }

    $compositeId = normalizeMovieId($movieId, $mediaType);
    $parsed = parseMovieId($compositeId);

    $stmt = $pdo->prepare("
        SELECT r.id, r.movie_id, r.rating, r.title, r.review_text as text, r.created_at as date, u.username 
        FROM reviews r 
        JOIN users u ON r.user_id = u.id 
        WHERE r.movie_id = ? OR r.movie_id = ?
        ORDER BY r.id DESC
    ");
    $stmt->execute([$compositeId, $parsed['id']]);
    $reviews = $stmt->fetchAll(PDO::FETCH_ASSOC);

    echo json_encode(['success' => true, 'reviews' => $reviews]);
    exit;
}

if ($action === 'get_rating_stats') {
    $movieId = $_GET['movie_id'] ?? $_GET['movieId'] ?? '';
    $mediaType = $_GET['media_type'] ?? 'movie';
    if (empty($movieId)) {
        echo json_encode(['success' => false, 'message' => 'ID inválido.']);
        exit;
    }

    $compositeId = normalizeMovieId($movieId, $mediaType);
    $parsed = parseMovieId($compositeId);

    // Seleciona a avaliação válida mais recente por usuário para este filme/série
    // Suportando reviews cadastrados com compositeId ("tv:1399") ou apenas id ("1399")
    $stmt = $pdo->prepare("
        SELECT r.user_id, r.rating
        FROM reviews r
        INNER JOIN (
            SELECT user_id, MAX(id) as max_id
            FROM reviews
            WHERE (movie_id = ? OR movie_id = ?)
              AND rating IS NOT NULL
              AND rating >= 0
              AND rating <= 10
            GROUP BY user_id
        ) latest ON r.id = latest.max_id
    ");
    $stmt->execute([$compositeId, $parsed['id']]);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $totalReviews = count($rows);
    $sum = 0.0;
    // Histograma de 1 a 10 (estrelas / notas inteiras arredondadas ou faixas)
    $distribution = array_fill(1, 10, 0);

    foreach ($rows as $row) {
        $val = (float)$row['rating'];
        $sum += $val;
        
        // Mapeia nota para faixa 1 a 10 (ex: 0 a 1 -> 1, 9.5 -> 10, etc.)
        $star = (int)round($val);
        if ($star < 1) $star = 1;
        if ($star > 10) $star = 10;
        $distribution[$star]++;
    }

    $average = $totalReviews > 0 ? round($sum / $totalReviews, 1) : 0.0;

    $distributionFormatted = [];
    for ($i = 10; $i >= 1; $i--) {
        $count = $distribution[$i];
        $pct = $totalReviews > 0 ? round(($count / $totalReviews) * 100, 1) : 0.0;
        $distributionFormatted[] = [
            'score' => $i,
            'count' => $count,
            'percentage' => $pct
        ];
    }

    echo json_encode([
        'success' => true,
        'movie_id' => $compositeId,
        'total' => $totalReviews,
        'average' => $average,
        'distribution' => $distributionFormatted
    ]);
    exit;
}

echo json_encode(['success' => false, 'message' => 'Ação inválida no servidor.']);
exit;
