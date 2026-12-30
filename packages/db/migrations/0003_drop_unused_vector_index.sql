-- [025-exact-vector-search] D35: retrieval ranks every chunk in scope exactly and never used this approximate index.
-- It cost memory and slowed down every import.

DROP INDEX IF EXISTS chunks_embedding_hnsw_idx;
