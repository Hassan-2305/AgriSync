from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import User


class UserSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    operator_id = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "username", "full_name", "email", "role", "operator_id"]

    def get_full_name(self, user) -> str:
        return user.get_full_name() or user.username

    def get_operator_id(self, user) -> int | None:
        profile = getattr(user, "operator_profile", None)
        return profile.id if profile else None


class LoginSerializer(TokenObtainPairSerializer):
    """Normal SimpleJWT login, plus the user object in the response so the UI needs one call."""

    def validate(self, attrs):
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user).data
        return data
