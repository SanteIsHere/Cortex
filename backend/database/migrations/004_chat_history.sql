-- Additive migration: apply after 001, 002 and 003 on databases created before chat history; never after the current schema.sql.
-- Status/role validation is enforced by the application; no CHECK enforcement assumed.
CREATE TABLE chat_conversations (
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    owner_user_id INT NOT NULL,
    creation_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    title VARCHAR(120) NOT NULL DEFAULT 'New conversation',
    status VARCHAR(16) NOT NULL DEFAULT 'active',
    last_turn_no INT UNSIGNED NOT NULL DEFAULT 0,
    active_request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    active_attempt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
    lease_expires_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    CONSTRAINT uq_chat_conversations_creation UNIQUE (owner_user_id, creation_key),
    INDEX idx_chat_conversations_owner_updated (owner_user_id, updated_at, conversation_id),
    CONSTRAINT fk_chat_conversations_owner FOREIGN KEY (owner_user_id)
        REFERENCES users(user_id) ON DELETE CASCADE
);

CREATE TABLE chat_messages (
    message_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    conversation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    turn_no INT UNSIGNED NOT NULL,
    role VARCHAR(16) NOT NULL,
    request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    status VARCHAR(16) NOT NULL,
    content TEXT NULL,
    request_context JSON NULL,
    recommendation_snapshot JSON NULL,
    model_name VARCHAR(100) NULL,
    prompt_version VARCHAR(40) NULL,
    attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
    error_code VARCHAR(64) NULL,
    created_at DATETIME(3) NOT NULL,
    completed_at DATETIME(3) NULL,
    CONSTRAINT uq_chat_messages_turn_role UNIQUE (conversation_id, turn_no, role),
    CONSTRAINT uq_chat_messages_request_role UNIQUE (conversation_id, request_id, role),
    CONSTRAINT fk_chat_messages_conversation FOREIGN KEY (conversation_id)
        REFERENCES chat_conversations(conversation_id) ON DELETE CASCADE
);
