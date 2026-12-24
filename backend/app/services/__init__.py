# Package initialization for services.
#
# Creates singleton service instances shared across the app so that cached
# config and session state are consistent within a worker process.

import logging

from app.services.elevenlabs_service import ElevenLabsService
from app.services.conversation_service import ConversationService
from app.services.contact_service import ContactService
from app.services.agent_service import AgentService
from app.services.auth_service import AuthService
from app.services.phone_service import PhoneService
from app.services.campaign_service import CampaignService
from app.services.schedule_service import ScheduleService
from app.services.plan_service import PlanService
from app.services.feed_service import FeedService
from app.services.sales_service import SalesService

logger = logging.getLogger(__name__)

# Singleton instances
elevenlabs_service = ElevenLabsService()
conversation_service = ConversationService()
contact_service = ContactService()
agent_service = AgentService()
auth_service = AuthService()
phone_service = PhoneService()
campaign_service = CampaignService()
schedule_service = ScheduleService()
plan_service = PlanService()
feed_service = FeedService()
sales_service = SalesService()

logger.info("Created singleton service instances")

__all__ = [
    "ElevenLabsService",
    "ConversationService",
    "ContactService",
    "AgentService",
    "AuthService",
    "PhoneService",
    "CampaignService",
    "ScheduleService",
    "PlanService",
    "FeedService",
    "SalesService",
    "elevenlabs_service",
    "conversation_service",
    "contact_service",
    "agent_service",
    "auth_service",
    "phone_service",
    "campaign_service",
    "schedule_service",
    "plan_service",
    "feed_service",
    "sales_service",
]
