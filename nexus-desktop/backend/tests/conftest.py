"""O TestClient se apresenta por padrão como "testclient", que não é um endereço, e o serviço trata uma origem que não
prova ser este computador como acesso de fora. Nos testes, quem não declara origem é o próprio computador.

Nenhum teste consulta o Tailscale real da máquina.
"""
import pytest
from fastapi.testclient import TestClient

from nexus_backend import network

_original = TestClient.__init__


def _from_this_computer_by_default(self, *args, **kwargs):
    kwargs.setdefault('client', ('127.0.0.1', 50000))
    _original(self, *args, **kwargs)


TestClient.__init__ = _from_this_computer_by_default


@pytest.fixture(autouse=True)
def _without_real_tailscale(monkeypatch):
    monkeypatch.setattr(network, 'tailscale_cli', lambda: None, raising=False)
