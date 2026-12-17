.PHONY: up down logs reset-db test lint

up:
	docker compose up --build -d

down:
	docker compose down

logs:
	docker compose logs -f

reset-db:
	docker compose stop postgis
	docker compose rm -f -v postgis
	docker compose up -d postgis

test:
	python3 -m pytest tests/ -q

lint:
	ruff check api tests
	black --check api tests
