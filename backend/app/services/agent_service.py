"""Agent management, persisted to the database.

Replaces the old Supabase `agents` table. These are the configurable calling
agents shown in the AgentsManagement / ClientAgentView pages.
"""

import logging
import time
import uuid

from app.db import Agent, db_session

logger = logging.getLogger(__name__)

_FIELDS = (
    "name",
    "purpose",
    "llm_model",
    "voice_id_en",
    "voice_id_fr",
    "eleven_labs_id",
    "phone_number",
    "status",
)


class AgentService:
    def list_agents(self, active_only: bool = False) -> list[dict]:
        with db_session() as db:
            query = db.query(Agent)
            if active_only:
                query = query.filter(Agent.status == "active")
            rows = query.order_by(Agent.created_at.desc()).all()
            return [a.to_dict() for a in rows]

    def create_agent(self, data: dict) -> dict:
        with db_session() as db:
            agent = Agent(
                id=str(uuid.uuid4()),
                status=data.get("status", "inactive"),
                created_at=time.time(),
            )
            for field in _FIELDS:
                if field in data:
                    setattr(agent, field, data[field])
            db.add(agent)
            db.flush()
            return agent.to_dict()

    def update_agent(self, agent_id: str, data: dict) -> dict | None:
        with db_session() as db:
            agent = db.get(Agent, agent_id)
            if not agent:
                return None
            for field in _FIELDS:
                if field in data:
                    setattr(agent, field, data[field])
            db.flush()
            return agent.to_dict()

    def toggle_status(self, agent_id: str) -> dict | None:
        with db_session() as db:
            agent = db.get(Agent, agent_id)
            if not agent:
                return None
            agent.status = "inactive" if agent.status == "active" else "active"
            db.flush()
            return agent.to_dict()

    def delete_agent(self, agent_id: str) -> bool:
        with db_session() as db:
            agent = db.get(Agent, agent_id)
            if not agent:
                return False
            db.delete(agent)
            return True
