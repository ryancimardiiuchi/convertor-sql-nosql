DROP TABLE IF EXISTS leituras_sensores;
DROP TABLE IF EXISTS mensagens_clientes;
DROP TABLE IF EXISTS comprovantes;
DROP TABLE IF EXISTS entregas;
DROP TABLE IF EXISTS veiculos;
DROP TABLE IF EXISTS clientes;

CREATE TABLE clientes (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  nome       VARCHAR(150) NOT NULL,
  email      VARCHAR(190) NOT NULL,
  cidade     VARCHAR(100) NOT NULL,
  criado_em  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE veiculos (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  placa      VARCHAR(10)  NOT NULL UNIQUE,
  modelo     VARCHAR(80)  NOT NULL,
  marca      VARCHAR(80)  NOT NULL,
  ano        INT          NOT NULL,
  status     VARCHAR(30)  NOT NULL,
  criado_em  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE entregas (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  cliente_id    INT           NOT NULL,
  veiculo_id    INT           NULL,
  data_entrega  DATE          NOT NULL,
  status        VARCHAR(30)   NOT NULL,
  endereco      VARCHAR(255)  NOT NULL,
  valor_frete   DECIMAL(10,2) NOT NULL,
  criado_em     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_entregas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_entregas_veiculo FOREIGN KEY (veiculo_id) REFERENCES veiculos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE comprovantes (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  entrega_id    INT          NOT NULL,
  tipo          VARCHAR(40)  NOT NULL,
  nome_arquivo  VARCHAR(190) NOT NULL,
  criado_em     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_comprovantes_entrega FOREIGN KEY (entrega_id) REFERENCES entregas(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE mensagens_clientes (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  cliente_id  INT          NOT NULL,
  tipo        VARCHAR(30)  NOT NULL,
  resumo      VARCHAR(255) NOT NULL,
  criado_em   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mensagens_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE leituras_sensores (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  veiculo_id     INT          NOT NULL,
  registrado_em  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  tipo_dado      VARCHAR(50)  NOT NULL,
  valor          VARCHAR(100) NOT NULL,
  atributos      JSON         NULL,
  CONSTRAINT fk_leituras_veiculo FOREIGN KEY (veiculo_id) REFERENCES veiculos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
