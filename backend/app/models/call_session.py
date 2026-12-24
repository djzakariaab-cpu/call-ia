import time
import uuid
from typing import List, Dict, Optional, Any

class CallSession:
    """Model for a call session with a user"""
    
    def __init__(
        self,
        session_id: Optional[str] = None,
        contact_name: str = "",
        agent_config: Optional[Dict[str, Any]] = None,
        language: str = "fr"
    ):
        """
        Initialize a new call session
        
        Args:
            session_id: Unique identifier for the session (generated if None)
            contact_name: Name of the contact
            agent_config: ElevenLabs agent configuration
            language: Language code for the conversation
        """
        self.session_id = session_id or str(uuid.uuid4())
        self.contact_name = contact_name
        self.agent_config = agent_config or {}
        self.language = language
        self.voice_id = agent_config.get("voice_id") if agent_config else None
        self.model_id = agent_config.get("model_id") if agent_config else None
        self.started_at = time.time()
        self.last_activity = time.time()
        self.conversation_history: List[Dict[str, str]] = []
        self.greeting_audio: Optional[str] = None
        
    def add_message(self, role: str, content: str) -> None:
        """
        Add a message to the conversation history
        
        Args:
            role: The message role ('user' or 'assistant')
            content: The message content
        """
        self.conversation_history.append({
            "role": role,
            "content": content,
            "timestamp": time.time()
        })
        self.last_activity = time.time()
        
    def get_conversation_history(self, limit: Optional[int] = None) -> List[Dict[str, str]]:
        """
        Get the conversation history
        
        Args:
            limit: Maximum number of messages to return (latest messages)
            
        Returns:
            List of conversation messages
        """
        if limit:
            return self.conversation_history[-limit:]
        return self.conversation_history
    
    def to_dict(self) -> Dict[str, Any]:
        """
        Convert session to dictionary
        
        Returns:
            Dictionary representation of the session
        """
        return {
            "session_id": self.session_id,
            "contact_name": self.contact_name,
            "voice_id": self.voice_id,
            "model_id": self.model_id,
            "language": self.language,
            "started_at": self.started_at,
            "last_activity": self.last_activity,
            "conversation_history": self.conversation_history,
            "greeting_audio": self.greeting_audio
        }
    
    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> 'CallSession':
        """
        Create a session from dictionary
        
        Args:
            data: Dictionary data
            
        Returns:
            CallSession instance
        """
        session = cls(
            session_id=data.get("session_id"),
            contact_name=data.get("contact_name", ""),
            agent_config={
                "voice_id": data.get("voice_id"),
                "model_id": data.get("model_id")
            },
            language=data.get("language", "fr")
        )
        session.started_at = data.get("started_at", time.time())
        session.last_activity = data.get("last_activity", time.time())
        session.conversation_history = data.get("conversation_history", [])
        session.greeting_audio = data.get("greeting_audio")
        return session