import logging
import re

logger = logging.getLogger(__name__)

class PhoneService:
    """Service for phone number operations"""
    
    @staticmethod
    def format_phone_number(phone_number):
        """
        Format phone number to E.164 international format
        
        Args:
            phone_number (str): The phone number to format
            
        Returns:
            str: The formatted phone number
        """
        # Remove all non-digit characters
        digits_only = re.sub(r'\D', '', phone_number)
        
        # Handle different country formats
        if phone_number.startswith('+'):
            # Already has plus, keep as is but ensure only digits after the plus
            return '+' + digits_only
        elif phone_number.startswith('00'):
            # International format starting with 00, replace with +
            return '+' + digits_only[2:]
        elif phone_number.startswith('0') and len(digits_only) > 9:
            # Likely a European number starting with 0
            # For French numbers (0033...), convert to +33...
            if digits_only.startswith('00'):
                return '+' + digits_only[2:]
            else:
                # Assume it's a French number like 06XXXXXXXX, convert to +336XXXXXXXX
                return '+33' + digits_only[1:]
        else:
            # Assume US/Canada number if no other indicators
            return '+1' + digits_only
    
    @staticmethod
    def is_valid_phone_number(phone_number):
        """
        Check if a phone number is valid
        
        Args:
            phone_number (str): The phone number to check
            
        Returns:
            bool: True if valid, False otherwise
        """
        # Basic validation - ensure we have at least X digits
        digits_only = re.sub(r'\D', '', phone_number)
        
        # Most phone numbers have at least 10 digits (excluding country code)
        if len(digits_only) < 10:
            return False
            
        # Implement more sophisticated validation rules here if needed
        
        return True
    
    @staticmethod
    def get_country_code(phone_number):
        """
        Extract the country code from a phone number
        
        Args:
            phone_number (str): The phone number
            
        Returns:
            str: The country code or None if unable to determine
        """
        # Format to E.164 first
        formatted = PhoneService.format_phone_number(phone_number)
        
        # Extract country code
        if formatted.startswith('+'):
            # Common country codes
            if formatted.startswith('+1'):
                return 'US/CA'  # United States or Canada
            elif formatted.startswith('+33'):
                return 'FR'     # France
            elif formatted.startswith('+44'):
                return 'GB'     # United Kingdom
            elif formatted.startswith('+49'):
                return 'DE'     # Germany
            elif formatted.startswith('+81'):
                return 'JP'     # Japan
            # Add more as needed
        
        # Default if unable to determine
        return None