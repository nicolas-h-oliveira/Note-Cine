<?php
/** Additive, idempotent upgrade: existing profile values and collections are retained. */
function ensureProfileSchema(PDO $pdo): void {
    $columns = array_column($pdo->query('SHOW COLUMNS FROM users')->fetchAll(PDO::FETCH_ASSOC), 'Field');
    $additions = [
        'display_name' => 'VARCHAR(80) NULL',
        'banner_position_x' => 'TINYINT UNSIGNED NOT NULL DEFAULT 50',
        'banner_position_y' => 'TINYINT UNSIGNED NOT NULL DEFAULT 50',
        'banner_fit' => "VARCHAR(10) NOT NULL DEFAULT 'cover'",
        'profile_background' => "VARCHAR(20) NOT NULL DEFAULT 'midnight'"
    ];
    foreach ($additions as $column => $definition) {
        if (!in_array($column, $columns, true)) {
            try {
                $pdo->exec("ALTER TABLE users ADD COLUMN `$column` $definition");
            } catch (PDOException $error) {
                // Another request may have completed the same upgrade concurrently.
                if (($error->errorInfo[1] ?? null) !== 1060) throw $error;
            }
        }
    }
}

function profilePlanLimit(string $role): ?int {
    if ($role === 'admin') return null;
    if (in_array($role, ['cinefilo', 'vip'], true)) return 10;
    return $role === 'nitro' ? 7 : 5;
}
